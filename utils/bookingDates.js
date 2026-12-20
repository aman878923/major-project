const DAY = 86_400_000;
const MAX_NIGHTS = 90;
const RESPONSE_WINDOW = 2 * DAY;
const dateKey = (date = new Date()) => date.toISOString().slice(0, 10);

function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && dateKey(new Date(time)) === value ? time : NaN;
}

function stayNights(checkIn, checkOut, now = new Date()) {
  const start = parseDate(checkIn);
  const length = (parseDate(checkOut) - start) / DAY;
  if (!(length >= 1 && length <= MAX_NIGHTS && checkIn >= dateKey(now))) return [];
  return Array.from({ length }, (_, index) => dateKey(new Date(start + index * DAY)));
}

function responseDeadline(booking) {
  return new Date(Math.min(+booking.createdAt + RESPONSE_WINDOW, parseDate(booking.checkIn) + DAY));
}

module.exports = { DAY, MAX_NIGHTS, RESPONSE_WINDOW, dateKey, parseDate, stayNights, responseDeadline };
