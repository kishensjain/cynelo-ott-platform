import User from "../models/user.model.js";
import bcrypt from "bcryptjs";
import asyncHandler from "../middlewares/asyncHandler.js";
import generateToken from "../utils/createToken.js";
import crypto from "crypto";
import Razorpay from "razorpay";

import type { HydratedDocument } from "mongoose";
import type { IUser } from "../models/user.model.js";

const serializeUser = (user: HydratedDocument<IUser>) => {
  const likedMovies = "likedMovies" in user ? user.likedMovies : [];
  const watchlistMovies =
    "watchlistMovies" in user && user.watchlistMovies.length
      ? user.watchlistMovies
      : likedMovies;

  return {
    _id: user._id,
    username: user.username,
    email: user.email,
    isAdmin: user.isAdmin,
    isSubscribed: user.isSubscribed,
    likedMovies,
    watchlistMovies,
  };
};

export const createUser = asyncHandler(async (req, res) => {
  const { username, email, password } = req.body;

  if (!username?.trim() || !email?.trim() || !password) {
    res.status(400);
    throw new Error("Please fill all the fields");
  }
  if (password.length < 6) {
    res.status(400);
    throw new Error("Password must be at least 6 characters");
  }

  const normalizedEmail = email.trim().toLowerCase();
  const userExists = await User.findOne({ email: normalizedEmail });
  if (userExists) {
    res.status(409);
    throw new Error("User already exists");
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const newUser = await User.create({
    username: username.trim(),
    email: normalizedEmail,
    password: hashedPassword,
  });
  generateToken(res, newUser._id);
  res.status(201).json(serializeUser(newUser));
});

export const loginUser = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const existingUser = await User.findOne({
    email: email?.trim().toLowerCase(),
  });

  if (
    !existingUser ||
    !(await bcrypt.compare(password || "", existingUser.password))
  ) {
    res.status(401);
    throw new Error("Invalid email or password");
  }

  generateToken(res, existingUser._id);
  res.json(serializeUser(existingUser));
});

export const logoutCurrentUser = asyncHandler(async (req, res) => {
  res.cookie("jwt", "", {
    httpOnly: true,
    expires: new Date(0),
    sameSite: "strict",
  });
  res.json({ message: "Logged out successfully" });
});

export const getAllUsers = asyncHandler(async (req, res) => {
  const users = await User.find({}).select("-password").sort({ createdAt: -1 });
  res.json(users);
});

export const getCurrentUserProfile = asyncHandler(async (req, res) => {
  if (!req.user) {
    res.status(401);
    throw new Error("Not authorized");
  }
  const user = await User.findById(req.user._id)
    .populate("likedMovies")
    .populate("watchlistMovies");
  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }
  res.json(serializeUser(user));
});

export const updateCurrentUserProfile = asyncHandler(async (req, res) => {
  if (!req.user) {
    res.status(401);
    throw new Error("Not authorized");
  }
  const user = await User.findById(req.user._id);
  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }

  if (req.body.username?.trim()) user.username = req.body.username.trim();
  if (req.body.email?.trim()) user.email = req.body.email.trim().toLowerCase();
  if (req.body.password) {
    if (req.body.password.length < 6) {
      res.status(400);
      throw new Error("Password must be at least 6 characters");
    }
    user.password = await bcrypt.hash(req.body.password, 10);
  }

  const updatedUser = await user.save();
  const profile = await User.findById(updatedUser._id)
    .populate("likedMovies")
    .populate("watchlistMovies");
  res.json(serializeUser(profile!));
});

export const subscribeUser = asyncHandler(async (req, res) => {
  res.status(410).json({
    message: "Direct subscription activation is no longer supported",
  });
});

export const createSubscriptionOrder = asyncHandler(async (req, res) => {
  if (!req.user) {
    res.status(401);
    throw new Error("Not authorized");
  }
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    res.status(503);
    throw new Error("Razorpay is not configured");
  }

  const user = await User.findById(req.user._id);
  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }
  if (user.isSubscribed) {
    res.status(409);
    throw new Error("Subscription is already active");
  }

  const amount = Number(process.env.RAZORPAY_SUBSCRIPTION_AMOUNT || 84900);
  if (!Number.isInteger(amount) || amount < 100) {
    res.status(500);
    throw new Error("Invalid Razorpay subscription amount");
  }

  const razorpay = new Razorpay({ key_id: keyId, key_secret: keySecret });
  const order = await razorpay.orders.create({
    amount,
    currency: process.env.RAZORPAY_CURRENCY || "INR",
    receipt: `sub_${String(user._id).slice(-20)}`,
    notes: { userId: String(user._id) },
  });

  user.pendingRazorpayOrderId = order.id;
  await user.save();

  res.json({ keyId, order });
});

export const verifySubscriptionPayment = asyncHandler(async (req, res) => {
  if (!req.user) {
    res.status(401);
    throw new Error("Not authorized");
  }

  const {
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: signature,
  } = req.body;
  if (!orderId || !paymentId || !signature) {
    res.status(400);
    throw new Error("Missing Razorpay payment details");
  }

  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) {
    res.status(503);
    throw new Error("Razorpay is not configured");
  }

  const user = await User.findById(req.user._id);
  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }
  if (!user.pendingRazorpayOrderId || user.pendingRazorpayOrderId !== orderId) {
    res.status(400);
    throw new Error("Razorpay order does not belong to this user");
  }

  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  const validSignature =
    signatureBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(signatureBuffer, expectedBuffer);
  if (!validSignature) {
    res.status(400);
    throw new Error("Payment signature verification failed");
  }

  user.isSubscribed = true;
  user.pendingRazorpayOrderId = undefined;
  user.razorpayOrderId = orderId;
  user.razorpayPaymentId = paymentId;
  await user.save();

  const populatedUser = await User.findById(user._id)
    .populate("likedMovies")
    .populate("watchlistMovies");
  res.json({
    message: "Subscription activated",
    user: serializeUser(populatedUser!),
  });
});

export const unsubscribeUser = asyncHandler(async (req, res) => {
  if (!req.user) {
    res.status(401);
    throw new Error("Not authorized");
  }

  const user = await User.findByIdAndUpdate(
    req.user._id,
    { isSubscribed: false },
    { returnDocument: "after" },
  ).populate("likedMovies").populate("watchlistMovies");

  if (!user) {
    res.status(404);
    throw new Error("User not found");
  }

  res.json({ message: "Subscription cancelled", user: serializeUser(user) });
});
