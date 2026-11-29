// Wrangler's file import accepts SQL text. Encode literals at this single boundary.
function quote(value) {
  if (typeof value !== 'string' || !value || /[\x00-\x1f\x7f]/.test(value)) {
    throw Error('Invalid staff field');
  }
  return "'" + value.replaceAll("'", "''") + "'";
}

export function staffSql({ id, name, email, role, restaurantId }, passwordHash, localFixture = false) {
  if (!['waiter', 'kitchen', 'cashier', 'manager'].includes(role)) throw Error('Unknown role');
  const now = quote(new Date().toISOString());
  const user = quote(id);
  const keep = localFixture ? ' ON CONFLICT(id) DO NOTHING' : '';
  const keepMembership = localFixture ? ' ON CONFLICT(userId) DO NOTHING' : '';
  return [
    `INSERT INTO "user"(id,name,email,emailVerified,createdAt,updatedAt) VALUES(${user},${quote(name)},${quote(email.toLowerCase())},0,${now},${now})${keep};`,
    `INSERT INTO account(id,accountId,userId,providerId,password,createdAt,updatedAt) VALUES(${quote('credential-' + id)},${user},${user},'credential',${quote(passwordHash)},${now},${now})${keep};`,
    `INSERT INTO staff(userId,restaurantId,role) VALUES(${user},${quote(restaurantId)},${quote(role)})${keepMembership};`,
  ].join('\n');
}

export function devStaffSql(staff, passwordHash) {
  if (process.env.APP_ENV !== 'development') throw Error('Development seed only');
  return staffSql(staff, passwordHash, true);
}
