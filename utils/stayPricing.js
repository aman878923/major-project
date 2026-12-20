const CLEANING_FEE = 500;
const ESTIMATED_TAX_RATE = 0.18;

function quoteStay(rate, nights) {
  const subtotal = rate * nights;
  const estimatedTax = Math.round(subtotal * ESTIMATED_TAX_RATE);
  const total = Math.round((subtotal + CLEANING_FEE + estimatedTax) * 100) / 100;
  return { nights, subtotal, cleaningFee: CLEANING_FEE, estimatedTax, total };
}

function stayTotalExpression(nights) {
  const subtotal = { $multiply: ["$price", nights] };
  const tax = { $floor: { $add: [{ $multiply: [subtotal, ESTIMATED_TAX_RATE] }, 0.5] } };
  const cents = { $multiply: [{ $add: [subtotal, CLEANING_FEE, tax] }, 100] };
  return { $divide: [{ $floor: { $add: [cents, 0.5] } }, 100] };
}

module.exports = { quoteStay, stayTotalExpression, CLEANING_FEE, ESTIMATED_TAX_RATE };
