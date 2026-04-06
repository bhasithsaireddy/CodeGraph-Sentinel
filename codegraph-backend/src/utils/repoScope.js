function scopeRepoForUser(repoName, userId) {
  const rawRepo = String(repoName || '').trim();
  const rawUserId = String(userId || '').trim();

  if (!rawRepo) {
    return rawRepo;
  }

  if (!rawUserId) {
    return rawRepo;
  }

  return `u:${rawUserId}:${rawRepo}`;
}

function scopeOwnerRepoForUser(owner, repo, userId) {
  return scopeRepoForUser(`${owner}/${repo}`, userId);
}

function unscopeRepo(scopedRepoName) {
  const raw = String(scopedRepoName || '').trim();
  const match = raw.match(/^u:[^:]+:(.+)$/);
  if (match) {
    return match[1];
  }

  return raw;
}

module.exports = {
  scopeRepoForUser,
  scopeOwnerRepoForUser,
  unscopeRepo
};
