export function votingPath(role, id) {
  const dashboard = role === 'ADMIN' ? 'admin' : role === 'BENEFICIARY' ? 'beneficiary' : 'donor';
  return `/${dashboard}/voting${id ? `/${id}` : ''}`;
}
