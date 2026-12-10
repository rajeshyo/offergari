/** Holds the Socket.IO server so services can emit without circular imports. */
let io = null;

const setIO = (instance) => {
  io = instance;
};

/** Emit to every socket of a user (each socket joins room `user:<id>`). */
function emitToUser(userId, event, payload) {
  if (io && userId) io.to(`user:${userId.toString()}`).emit(event, payload);
}

const emitToAdmins = (event, payload) => io && io.to('admins').emit(event, payload);

const getIO = () => io;

module.exports = { setIO, getIO, emitToUser, emitToAdmins };
