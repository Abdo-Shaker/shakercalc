import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const IGNORE_DIRS = new Set(['node_modules', 'dist', '.git', '.gradle', 'build', '.idea']);
const IGNORE_PATHS = new Set(['android/app/src/main/assets/public']);
const IGNORE_FILES = new Set(['local.properties', '.DS_Store']);

function collectFiles(dir, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (IGNORE_PATHS.has(rel)) continue;
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      out.push(...collectFiles(path.join(dir, entry.name), rel));
    } else if (entry.isFile()) {
      if (IGNORE_FILES.has(entry.name)) continue;
      out.push({
        rel,
        abs: path.join(dir, entry.name),
      });
    }
  }
  return out;
}

async function ghApi(endpoint, token, options = {}) {
  const res = await fetch(`https://api.github.com${endpoint}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { message: text };
  }
  if (!res.ok) {
    const err = new Error(`GitHub API ${res.status} on ${endpoint}: ${json?.message || text}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

async function main() {
  console.log('\n=== ShakerCalc -> GitHub Cloud APK Uploader ===\n');
  console.log('Need a GitHub token? Open: https://github.com/settings/tokens/new?scopes=repo,workflow');
  console.log('Select "repo" and "workflow" checkboxes, generate token, and paste below.\n');

  const rl = readline.createInterface({ input, output });
  try {
    const token = (process.env.GITHUB_TOKEN || (await rl.question('GitHub Personal Access Token: '))).trim();
    if (!token) throw new Error('Token is required.');

    const user = await ghApi('/user', token);
    const owner = user.login;
    console.log(`Signed in as: ${owner}`);

    const repoInput = (await rl.question('Repository name [shakercalc]: ')).trim() || 'shakercalc';
    const visInput = (await rl.question('Public repo? (Public gets unlimited free Actions minutes) [Y/n]: ')).trim().toLowerCase();
    const isPrivate = visInput === 'n' || visInput === 'no' || visInput === 'private';

    let repo;
    try {
      repo = await ghApi(`/repos/${owner}/${repoInput}`, token);
      console.log(`Using existing repository ${owner}/${repoInput}`);
    } catch (e) {
      if (e.status !== 404) throw e;
      repo = await ghApi('/user/repos', token, {
        method: 'POST',
        body: JSON.stringify({
          name: repoInput,
          private: isPrivate,
          auto_init: true,
          description: 'ShakerCalc — Casio fx-991ES PLUS Android Calculator',
        }),
      });
      console.log(`Created repository ${owner}/${repoInput}`);
      await new Promise((r) => setTimeout(r, 1500));
    }

    const defaultBranch = repo.default_branch || 'main';
    let baseCommitSha = null;
    let baseTreeSha = null;
    try {
      const ref = await ghApi(`/repos/${owner}/${repoInput}/git/ref/heads/${defaultBranch}`, token);
      baseCommitSha = ref.object.sha;
      const commit = await ghApi(`/repos/${owner}/${repoInput}/git/commits/${baseCommitSha}`, token);
      baseTreeSha = commit.tree.sha;
    } catch {
      // Empty repo without initial commit: bootstrap with README
      await ghApi(`/repos/${owner}/${repoInput}/contents/README.md`, token, {
        method: 'PUT',
        body: JSON.stringify({
          message: 'Initial commit',
          content: Buffer.from('# ShakerCalc\n').toString('base64'),
        }),
      });
      const ref = await ghApi(`/repos/${owner}/${repoInput}/git/ref/heads/${defaultBranch}`, token);
      baseCommitSha = ref.object.sha;
      const commit = await ghApi(`/repos/${owner}/${repoInput}/git/commits/${baseCommitSha}`, token);
      baseTreeSha = commit.tree.sha;
    }

    const files = collectFiles(ROOT);
    console.log(`Uploading ${files.length} source files (skipping node_modules/dist)...`);

    const treeEntries = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const buf = fs.readFileSync(f.abs);
      const blob = await ghApi(`/repos/${owner}/${repoInput}/git/blobs`, token, {
        method: 'POST',
        body: JSON.stringify({
          content: buf.toString('base64'),
          encoding: 'base64',
        }),
      });
      const isExec = f.rel.endsWith('gradlew') || f.rel.endsWith('.sh');
      treeEntries.push({
        path: f.rel,
        mode: isExec ? '100755' : '100644',
        type: 'blob',
        sha: blob.sha,
      });
      if ((i + 1) % 10 === 0 || i === files.length - 1) {
        console.log(`  Uploaded ${i + 1}/${files.length} files`);
      }
    }

    const tree = await ghApi(`/repos/${owner}/${repoInput}/git/trees`, token, {
      method: 'POST',
      body: JSON.stringify({ base_tree: baseTreeSha, tree: treeEntries }),
    });

    const commitMessage = `Update ShakerCalc (${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC)`;
    const commit = await ghApi(`/repos/${owner}/${repoInput}/git/commits`, token, {
      method: 'POST',
      body: JSON.stringify({
        message: commitMessage,
        tree: tree.sha,
        parents: [baseCommitSha],
      }),
    });

    await ghApi(`/repos/${owner}/${repoInput}/git/refs/heads/${defaultBranch}`, token, {
      method: 'PATCH',
      body: JSON.stringify({ sha: commit.sha }),
    });

    console.log(`\nUpload complete! Commit: ${commit.sha.slice(0, 7)} — "${commitMessage}"`);
    console.log(`GitHub Actions is now compiling ShakerCalc.apk in the cloud.`);
    console.log(`Open in browser: https://github.com/${owner}/${repoInput}/actions`);
    console.log('Wait ~2 minutes for the run with the new timestamp, then download "ShakerCalc-APK" at the bottom!\n');
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error('\nUpload failed:', err.message);
  process.exit(1);
});
