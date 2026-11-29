import { hashPassword } from 'better-auth/crypto';
import { devStaffSql } from './staff-sql.mjs';

if (process.env.APP_ENV !== 'development') throw Error('Development seed only');
const passwordHash = await hashPassword('TableFlow-Local1!');
for (const restaurantId of ['r1', 'r2']) {
  for (const role of ['waiter', 'kitchen', 'cashier', 'manager']) {
    const login = restaurantId === 'r1' ? role : role + '2';
    const name = {waiter: 'Anu', kitchen: 'Ravi', cashier: 'Leela', manager: 'Meera'}[role];
    console.log(devStaffSql({
      id: 'dev-' + restaurantId + '-' + role,
      name, email: login + '@tableflow.test', restaurantId, role,
    }, passwordHash));
  }
}
