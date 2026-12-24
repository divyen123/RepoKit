export const ROLES = ['owner', 'admin', 'developer', 'viewer'];

const ROLE_RANK = {
  viewer: 1,
  developer: 2,
  admin: 3,
  owner: 4,
};

export function hasMinRole(role, required) {
  return (ROLE_RANK[role] || 0) >= (ROLE_RANK[required] || 99);
}

/**
 * Why a role change must be refused, or null if it is allowed. `members` is everyone in the project.
 * Admins can manage members, but only an owner can create another owner or change one.
 */
export function roleChangeError(members, { actorId, targetId, nextRole }) {
  const roleOf = (userId) => members.find((member) => member.userId === userId)?.role;
  const currentRole = roleOf(targetId);

  if ((currentRole === 'owner' || nextRole === 'owner') && roleOf(actorId) !== 'owner') {
    return { status: 403, error: 'Only an owner can make someone an owner or change an owner\'s role.' };
  }
  const ownerCount = members.filter((member) => member.role === 'owner').length;
  if (currentRole === 'owner' && nextRole !== 'owner' && ownerCount === 1) {
    return { status: 409, error: 'A project needs at least one owner. Make someone else an owner first.' };
  }
  return null;
}

export function isProdEnv(environment = '') {
  return /^prod(?:uction)?$/i.test(String(environment).trim());
}

export function canPerform(role, action, context = {}) {
  const env = context.environment || '';
  switch (action) {
    case 'project:read':
    case 'env:list_keys':
    case 'schema:read':
    case 'prompt:read':
      return hasMinRole(role, 'viewer');

    case 'env:reveal':
      return isProdEnv(env) ? hasMinRole(role, 'admin') : hasMinRole(role, 'developer');

    case 'env:write':
    case 'env:delete':
    case 'env:share':
      return isProdEnv(env) ? hasMinRole(role, 'admin') : hasMinRole(role, 'developer');

    case 'env:audit_read':
    case 'member:manage':
    case 'token:cancel_any':
    case 'db:connection_write':
    case 'llm:key_write':
    case 'llm:key_delete':
      return hasMinRole(role, 'admin');

    case 'schema:query':
    case 'schema:note_write':
    case 'prompt:write':
    case 'eval:run':
      return hasMinRole(role, 'developer');

    case 'project:delete':
      return hasMinRole(role, 'owner');

    default:
      return false;
  }
}
