const Booking = require("../models/booking");
const User = require("../models/user");
const { collectBookingEvents } = require("../utils/bookingNotifications");
const { emitToUser } = require("../utils/socket");

module.exports = async (req, res) => {
  const user = req.user._id;
  const now = new Date();
  const prevLastRead = req.user.notificationsLastReadAt
    ? new Date(req.user.notificationsLastReadAt)
    : new Date(0);

  const bookings = await Booking.find({
    $or: [{ host: user }, { guest: user }],
    kind: { $ne: "block" },
  })
    .select("host status listingTitle checkIn checkOut createdAt notifications")
    .sort({ updatedAt: -1 })
    .limit(100)
    .lean();

  const notifications = [];
  for (const booking of bookings) {
    const { role, events } = collectBookingEvents(booking, user, now);
    for (const event of events) {
      const at = event.at ? new Date(event.at) : now;
      notifications.push({
        ...event,
        at,
        isUnread: at > prevLastRead,
        role,
        booking,
      });
    }
  }
  notifications.sort((a, b) => b.at - a.at);

  await User.updateOne({ _id: user }, { $set: { notificationsLastReadAt: now } });
  res.locals.unreadNotifications = 0;
  emitToUser(user, "notifications:updated", { unreadCount: 0, cleared: true });

  res.render("bookings/notifications.ejs", { notifications });
};
