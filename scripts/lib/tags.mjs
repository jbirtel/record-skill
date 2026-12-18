import { spawnSync } from 'node:child_process';

const git = (cwd, args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
};

/**
 * The topic of a commit subject, taken from the commit convention:
 *   feat(file-upload): ...          -> file-upload   (conventional commit scope)
 *   [MF-884] feat(file-preview): .. -> file-preview  (a ticket key in front is skipped)
 *   fix: onbehalf - prefill ...     -> onbehalf      (area in front of " - ")
 * Returns null when the subject names no topic.
 */
export function topicOf(subject) {
  const m = /^(?:\[[^\]]+\]\s*)?[a-z]+(?:\(([^)]+)\))?!?:\s*(.*)$/i.exec(subject.trim());
  if (!m) return null;
  if (m[1]) return m[1].trim().toLowerCase();
  const area = /^([\w-]+) - /.exec(m[2]);
  return area ? area[1].toLowerCase() : null;
}

/**
 * Topics for the intro's tags, read from the commits of the current branch: everything it has on
 * top of the repository's default branch, or the latest commit when there is nothing on top.
 * Most frequent first, four at most. An empty list when this is no git repository or no commit
 * names a topic; the caller then simply shows no tags.
 */
export function tagsFromCommits(cwd) {
  if (!git(cwd, ['rev-parse', '--is-inside-work-tree'])) return [];
  const base = git(cwd, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])
    || ['origin/main', 'origin/master', 'main', 'master'].find(b => git(cwd, ['rev-parse', '--verify', '--quiet', b])) || '';
  const fork = base ? git(cwd, ['merge-base', 'HEAD', base]) : '';
  let subjects = fork ? git(cwd, ['log', '--no-merges', '--format=%s', `${fork}..HEAD`]) : '';
  if (!subjects) subjects = git(cwd, ['log', '--no-merges', '--format=%s', '-1']);
  const count = new Map();
  for (const line of subjects.split('\n')) {
    const topic = topicOf(line);
    if (topic && topic !== 'wip') count.set(topic, (count.get(topic) || 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([topic]) => topic);
}
