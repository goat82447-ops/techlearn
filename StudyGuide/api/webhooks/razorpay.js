const {
  markPaymentPaid,
  rawBody,
  required,
  safeEqualHex,
  sendError,
} = require("../_shared");
const crypto = require("node:crypto");
const { tierAmount } = require("../_pricing");

async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).send("Method not allowed.");
  try {
    const body = await rawBody(req);
    const supplied = req.headers["x-razorpay-signature"] || "";
    const expected = crypto.createHmac("sha256", required("RAZORPAY_WEBHOOK_SECRET")).update(body).digest("hex");
    if (!safeEqualHex(supplied, expected)) return res.status(401).send("Invalid webhook signature.");
    const event = JSON.parse(body.toString("utf8"));
    if (event.event === "payment_link.paid") {
      const link = event.payload?.payment_link?.entity;
      const notes = link?.notes || {};
      if (link?.status !== "paid" || !Number.isSafeInteger(link.amount_paid)) {
        return res.status(400).send("Razorpay payment link is not fully paid.");
      }
      if (link.reference_id !== notes.payment_id) {
        return res.status(400).send("Razorpay purchase references do not match.");
      }
      if (!["Go", "Pro"].includes(notes.tier) ||
          link.currency !== "INR" ||
          link.amount_paid !== tierAmount(notes.tier)) {
        return res.status(400).send("Razorpay payment amount or tier does not match the purchase.");
      }
      await markPaymentPaid(
        "razorpay",
        link.id,
        notes.payment_id,
        notes.tier,
        notes.user_id,
        link.amount_paid,
        link.currency,
      );
    }
    if (event.event === "qr_code.credited") {
      const qr = event.payload?.qr_code?.entity;
      const payment = event.payload?.payment?.entity;
      const notes = qr?.notes || payment?.notes || {};
      if (!["Go", "Pro"].includes(notes.tier) ||
          !Number.isSafeInteger(payment?.amount) ||
          payment.amount !== tierAmount(notes.tier) ||
          payment.currency !== "INR") {
        return res.status(400).send("Razorpay QR payment amount or tier does not match.");
      }
      await markPaymentPaid(
        "razorpay",
        qr?.id,
        notes.payment_id,
        notes.tier,
        notes.user_id,
        payment.amount,
        payment.currency,
      );
    }
    return res.status(200).send("ok");
  } catch (error) {
    return sendError(res, error);
  }
}

module.exports = handler;
module.exports.config = { api: { bodyParser: false } };
