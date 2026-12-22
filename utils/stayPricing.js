function quoteStay(rate, nights, cleaningFee = 0) {
  const subtotal = rate * nights;
  const total = Math.round((subtotal + cleaningFee) * 100) / 100;
  return { nights, subtotal, cleaningFee, total };
}

function stayTotalExpression(nights) {
  const subtotal = { $multiply: ["$price", nights] };
  const cents = { $multiply: [{ $add: [subtotal, { $ifNull: ["$cleaningFee", 0] }] }, 100] };
  return { $divide: [{ $floor: { $add: [cents, 0.5] } }, 100] };
}

function calculateRefund({ total = 0, checkIn, cancellationPolicy = "flexible" }, cancelledBy = "guest", now = new Date()) {
  let refundPercentage = 0;
  if (cancelledBy === "host") {
    refundPercentage = 100;
  } else {
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const checkInUtc = Date.parse(`${checkIn}T00:00:00Z`);
    const daysBefore = Number.isFinite(checkInUtc) ? Math.floor((checkInUtc - todayUtc) / 86400000) : 0;
    if (cancellationPolicy === "flexible") {
      refundPercentage = daysBefore >= 1 ? 100 : 0;
    } else if (cancellationPolicy === "moderate") {
      refundPercentage = daysBefore >= 5 ? 100 : daysBefore >= 1 ? 50 : 0;
    } else if (cancellationPolicy === "strict") {
      refundPercentage = daysBefore >= 14 ? 100 : daysBefore >= 7 ? 50 : 0;
    }
  }
  const refundAmount = Math.round(Number(total || 0) * (refundPercentage / 100) * 100) / 100;
  return { refundPercentage, refundAmount };
}

module.exports = { quoteStay, stayTotalExpression, calculateRefund };
