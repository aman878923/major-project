const { Server } = require("socket.io");

let io = null;

function onlyForHandshake(middleware) {
  return (req, res, next) => {
    if (req._query?.sid === undefined) {
      return middleware(req, res, next);
    }
    return next();
  };
}

function initSocket(httpServer, { sessionMiddleware, passport }) {
  io = new Server(httpServer, {
    cors: { origin: false },
  });

  // Share express-session and Passport authentication on the initial handshake
  io.engine.use(onlyForHandshake(sessionMiddleware));
  io.engine.use(onlyForHandshake(passport.initialize()));
  io.engine.use(onlyForHandshake(passport.session()));

  io.use((socket, next) => {
    const req = socket.request;
    if (!req.user?._id || !req.session) {
      return next(new Error("Unauthorized"));
    }
    const userVersion = req.user.sessionVersion || 1;
    const sessionVersion = req.session.sessionVersion ?? 1;
    if (sessionVersion !== userVersion) {
      return next(new Error("Session expired"));
    }
    return next();
  });

  io.on("connection", (socket) => {
    const userId = String(socket.request.user._id);
    socket.join(`user:${userId}`);
  });

  return io;
}

function getIO() {
  return io;
}

function emitToUser(userId, event, payload) {
  if (!io || !userId) return;
  io.to(`user:${String(userId)}`).emit(event, payload);
}

async function disconnectRevokedSockets(userId, currentVersion) {
  if (!io || !userId) return;
  const sockets = await io.in(`user:${String(userId)}`).fetchSockets();
  for (const sock of sockets) {
    const sockVersion = sock.request?.session?.sessionVersion ?? 1;
    if (sockVersion !== currentVersion) {
      sock.disconnect(true);
    }
  }
}

module.exports = { initSocket, getIO, emitToUser, disconnectRevokedSockets };
