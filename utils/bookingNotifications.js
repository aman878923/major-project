const Booking = require("../models/booking");
const { responseDeadline, RESPONSE_WINDOW } = require("./bookingDates");

const EXPIRED_MSG = "The booking request expired.";

function collectBookingEvents(booking, userId, now = new Date()) {
  const role = booking.host.equals(userId) ? "host" : "guest";
  const events = [...(booking.notifications || [])];

  if (role === "host") {
    events.push({ audience: "host", message: "A guest requested a stay.", at: booking.createdAt });
  }

  const deadline = responseDeadline(booking);
  const isExpired = booking.status === "expired" || (booking.status === "pending" && deadline <= now);
  const hasExpiredEvent = events.some((ev) => ev.message === EXPIRED_MSG);
  if (isExpired && !hasExpiredEvent) {
    events.push({ audience: "both", message: EXPIRED_MSG, at: deadline });
  }

  return {
    role,
    events: events.filter((ev) => ev.audience === role || ev.audience === "both"),
  };
}

async function countUnreadNotifications(user) {
  if (!user?._id) return 0;
  const userId = user._id;
  const lastRead = user.notificationsLastReadAt ? new Date(user.notificationsLastReadAt) : new Date(0);
  const now = new Date();
  const expiredCutoff = new Date(+now - RESPONSE_WINDOW);

  const bookings = await Booking.find({
    $and: [
      { $or: [{ host: userId }, { guest: userId }] },
      { kind: { $ne: "block" } },
      {
        $or: [
          { updatedAt: { $gt: lastRead } },
          { status: "pending", createdAt: { $lte: expiredCutoff } },
        ],
      },
    ],
  })
    .select("host status createdAt notifications")
    .sort({ updatedAt: -1 })
    .limit(50)
    .lean();

  let unread = 0;
  for (const booking of bookings) {
    const { events } = collectBookingEvents(booking, userId, now);
    for (const ev of events) {
      if (ev.at && new Date(ev.at) > lastRead && new Date(ev.at) <= now) unread++;
    }
  }
  return unread;
}

module.exports = { collectBookingEvents, countUnreadNotifications, EXPIRED_MSG };
