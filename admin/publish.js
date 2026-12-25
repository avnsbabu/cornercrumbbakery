/* Saving. On your computer (npm start) the admin writes to the project folder.
   On the live site it commits to GitHub, which checks that your token is allowed to. */
(function () {
  "use strict";
  const FILE = "data/site.json";
  const text = (content) => JSON.stringify(content, null, 2) + "\n";

  class Conflict extends Error {}
  const conflict = () => new Conflict("The site was changed somewhere else since you started this draft. Discard your draft to load the newest version, or publish anyway to replace it with yours.");

  /* ---------- Local folder ---------- */
  const local = {
    async available() {
      if (!["localhost", "127.0.0.1"].includes(location.hostname)) return false;
      return fetch("/__admin/ping").then((r) => r.ok && r.json()).then((j) => !!(j && j.local), () => false);
    },
    async save(draft, force) {
      if (!force && JSON.stringify(await CC.fetchContent()) !== draft.base) throw conflict();
      const res = await fetch("/__admin/save", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: draft.content, images: draft.images, deleted: draft.deleted }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Saving failed");
    },
  };

  /* ---------- GitHub ---------- */
  // The token lives in this tab only and is forgotten when the tab closes
  const TOKEN = "cc-github-token", REPO = "cc-github-repo";
  const github = {
    repo: () => localStorage.getItem(REPO) || "avnsbabu/cornercrumbbakery",
    branch: "main",
    connected: () => !!sessionStorage.getItem(TOKEN),
    disconnect: () => sessionStorage.removeItem(TOKEN),

    async api(path, options = {}) {
      const res = await fetch(`https://api.github.com/repos/${this.repo()}${path}`, {
        method: options.method || "GET", cache: "no-store",
        headers: { Authorization: "Bearer " + sessionStorage.getItem(TOKEN), Accept: options.accept || "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
        body: options.body && JSON.stringify(options.body),
      });
      if (res.ok) return res.json();
      const messages = {
        401: "GitHub didn't accept this token. It may be mistyped or expired.",
        403: "This token isn't allowed to do that. It needs Contents: Read and write on this repository.",
        404: "GitHub couldn't find that. Check the repository name, and that the token has access to it.",
        409: "The site was updated while publishing. Please publish again.",
        422: "The site was updated while publishing. Please publish again.",
      };
      const err = new Error(messages[res.status] || `GitHub error ${res.status}. Please try again.`);
      err.status = res.status;
      throw err;
    },
    async connect(repo, token) {
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Enter the repository as owner/name.");
      localStorage.setItem(REPO, repo);
      sessionStorage.setItem(TOKEN, token);
      try {
        const info = await this.api("");
        if (!info.permissions || !info.permissions.push) throw new Error("This token can read the repository but not change it.");
      } catch (e) { this.disconnect(); throw e; }
    },
    read(ref) {
      return this.api(`/contents/${FILE}?ref=${ref}`, { accept: "application/vnd.github.raw+json" });
    },
    // Everything goes in as one commit, so the site never shows half a change
    async save(draft, force) {
      const head = (await this.api(`/git/ref/heads/${this.branch}`)).object.sha;
      if (!force && JSON.stringify(await this.read(head)) !== draft.base) throw conflict();
      const treeSha = (await this.api(`/git/commits/${head}`)).tree.sha;
      const tree = [{ path: FILE, mode: "100644", type: "blob", content: text(draft.content) }];
      for (const [path, dataUrl] of Object.entries(draft.images)) {
        const blob = await this.api("/git/blobs", { method: "POST", body: { content: dataUrl.split(",")[1], encoding: "base64" } });
        tree.push({ path, mode: "100644", type: "blob", sha: blob.sha });
      }
      if (draft.deleted.length) {
        const existing = new Set((await this.api(`/git/trees/${treeSha}?recursive=1`)).tree.map((f) => f.path));
        draft.deleted.filter((p) => existing.has(p)).forEach((path) => tree.push({ path, mode: "100644", type: "blob", sha: null }));
      }
      const newTree = await this.api("/git/trees", { method: "POST", body: { base_tree: treeSha, tree } });
      const commit = await this.api("/git/commits", { method: "POST", body: { message: "Update site content from admin", tree: newTree.sha, parents: [head] } });
      await this.api(`/git/refs/heads/${this.branch}`, { method: "PATCH", body: { sha: commit.sha, force: false } });
    },
  };

  window.Publish = { local, github, Conflict };
})();
