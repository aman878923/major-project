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

module.exports = { quoteStay, stayTotalExpression };
