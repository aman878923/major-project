const crypto = require("node:crypto");
const QRCode = require("qrcode");

const FALLBACK_SECRET = "thisshouldbeabettersecret";

function getSigningSecret() {
  return process.env.SECRET || FALLBACK_SECRET;
}

function generateCheckInCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signReceipt(booking) {
  const id = String(booking.bookingId || booking._id || "");
  const listingId = String(booking.listingId || booking.listing?._id || booking.listing || "");
  const checkIn = String(booking.checkIn || "");
  const checkOut = String(booking.checkOut || "");
  const total = String(booking.total ?? "");
  const status = String(booking.status || "");
  const payload = `${id}|${listingId}|${checkIn}|${checkOut}|${total}|${status}`;
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(payload)
    .digest("hex")
    .slice(0, 32);
}

function verifyReceiptSignature(booking, candidateSig) {
  if (typeof candidateSig !== "string" || !/^[a-f0-9]{32}$/i.test(candidateSig)) {
    return false;
  }
  const expected = signReceipt(booking);
  return timingSafeEqualStr(expected, candidateSig.toLowerCase());
}

async function generateQrDataUrl(url) {
  try {
    return await QRCode.toDataURL(url, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: 140,
      color: { dark: "#1b2621", light: "#ffffff" },
    });
  } catch {
    return null;
  }
}

async function generateQrBuffer(url) {
  try {
    return await QRCode.toBuffer(url, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: 160,
      color: { dark: "#1b2621", light: "#ffffff" },
    });
  } catch {
    return null;
  }
}

module.exports = {
  generateCheckInCode,
  timingSafeEqualStr,
  signReceipt,
  verifyReceiptSignature,
  generateQrDataUrl,
  generateQrBuffer,
};
