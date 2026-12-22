const Booking = require("../models/booking");
const { responseDeadline } = require("../utils/bookingDates");

module.exports = async (req, res) => {
  const user = req.user._id;
  const now = new Date();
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
    const role = booking.host.equals(user) ? "host" : "guest";
    const events = [...(booking.notifications || [])];
    if (role === "host") {
      events.push({ audience: "host", message: "A guest requested a stay.", at: booking.createdAt });
    }
    const deadline = responseDeadline(booking);
    if (booking.status === "expired" || (booking.status === "pending" && deadline <= now)) {
      events.push({ audience: "both", message: "The booking request expired.", at: deadline });
    }
    for (const event of events) {
      if (event.audience === role || event.audience === "both") notifications.push({ ...event, role, booking });
    }
  }
  notifications.sort((a, b) => b.at - a.at);
  res.render("bookings/notifications.ejs", { notifications });
};
