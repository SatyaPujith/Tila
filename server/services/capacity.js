import College from '../models/College.js';

const COUNTER = { student: ['studentCount', 'studentCapacity'], lecturer: ['lecturerCount', 'lecturerCapacity'] };

// Atomically reserves one seat. The filter only matches while count < capacity,
// so concurrent registrations can't push the college over its limit.
// Returns true when a seat was reserved. Roles without a capacity always succeed.
export const reserveSeat = async (collegeId, role) => {
  const fields = COUNTER[role];
  if (!fields) return true;
  const [count, capacity] = fields;
  const updated = await College.findOneAndUpdate(
    { _id: collegeId, $expr: { $lt: [`$${count}`, `$${capacity}`] } },
    { $inc: { [count]: 1 } },
    { new: true }
  );
  return Boolean(updated);
};

export const releaseSeat = async (collegeId, role) => {
  const fields = COUNTER[role];
  if (!fields) return;
  const [count] = fields;
  await College.updateOne({ _id: collegeId, [count]: { $gt: 0 } }, { $inc: { [count]: -1 } });
};
