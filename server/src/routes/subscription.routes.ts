import express from "express";
import {
  createSubscriptionOrder,
  subscribeUser,
  unsubscribeUser,
  verifySubscriptionPayment,
} from "../controllers/user.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";

const router = express.Router();

router.post("/subscribe", authenticate, subscribeUser);
router.post("/order", authenticate, createSubscriptionOrder);
router.post("/verify", authenticate, verifySubscriptionPayment);
router.post("/unsubscribe", authenticate, unsubscribeUser);

export default router;
