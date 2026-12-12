import { useState } from "react";
import { CreditCard, LockKeyhole, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router";
import toast from "react-hot-toast";
import { useAuthStore } from "@/store/authStore";
import { Button } from "@/components/ui/button";
import { usersApi } from "@/api/users";
import { errorMessage } from "@/lib/api";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

declare global {
  interface Window {
    Razorpay?: new (options: {
      key: string;
      amount: number;
      currency: string;
      name: string;
      description: string;
      order_id: string;
      handler: (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => void;
      modal?: { ondismiss?: () => void };
      prefill?: { name?: string; email?: string };
      theme?: { color?: string };
    }) => { open: () => void };
  }
}

const loadRazorpay = () =>
  new Promise<void>((resolve, reject) => {
    if (window.Razorpay) {
      resolve();
      return;
    }
    const script = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]',
    );
    if (script) {
      script.addEventListener("load", () => resolve(), { once: true });
      script.addEventListener("error", () => reject(new Error("Failed to load Razorpay")), {
        once: true,
      });
      return;
    }

    const newScript = document.createElement("script");
    newScript.src = "https://checkout.razorpay.com/v1/checkout.js";
    newScript.async = true;
    newScript.onload = () => resolve();
    newScript.onerror = () => reject(new Error("Failed to load Razorpay"));
    document.body.appendChild(newScript);
  });

function SubscribeButton({ onSubscribed }: { onSubscribed?: () => void }) {
  const navigate = useNavigate();
  const user = useAuthStore((state) => state.user);
  const subscribe = useAuthStore((state) => state.subscribe);
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (user?.isSubscribed) return null;

  const openPayment = () => {
    if (!user) {
      navigate("/login");
      return;
    }
    setOpen(true);
  };

  const submitPayment = async () => {
    setSubmitting(true);
    try {
      await loadRazorpay();
      const { keyId, order } = await usersApi.createSubscriptionOrder();
      const RazorpayCheckout = window.Razorpay;
      if (!RazorpayCheckout) {
        throw new Error("Razorpay checkout could not be initialized");
      }

      const checkout = new RazorpayCheckout({
        key: keyId,
        amount: order.amount,
        currency: order.currency,
        name: "Cynelo",
        description: "Cynelo Unlimited monthly subscription",
        order_id: order.id,
        prefill: {
          name: user?.username,
          email: user?.email,
        },
        theme: { color: "#fbbf24" },
        handler: async (payment) => {
          try {
            await subscribe(payment);
            toast.success("Subscription activated");
            setOpen(false);
            onSubscribed?.();
          } catch (error) {
            toast.error(errorMessage(error));
          } finally {
            setSubmitting(false);
          }
        },
        modal: {
          ondismiss: () => setSubmitting(false),
        },
      });
      checkout.open();
    } catch (error) {
      setSubmitting(false);
      toast.error(error instanceof Error ? error.message : "Payment failed");
    }
  };

  return (
    <>
      <Button onClick={openPayment} className="gap-2">
        <LockKeyhole className="h-4 w-4" />
        Subscribe to unlock
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-100">
              <CreditCard className="h-5 w-5 text-amber-300" />
              Start your subscription
            </DialogTitle>
            <DialogDescription>
              Complete your secure Razorpay checkout to activate unlimited access.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="rounded-lg border border-amber-300/20 bg-amber-300/5 p-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-slate-300">Cynelo Unlimited</span>
                <span className="font-medium text-amber-200">₹849 / month</span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Unlock movie details, reviews, and subscriber content.
              </p>
            </div>
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Payment details are handled securely by Razorpay.
            </p>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button onClick={submitPayment} disabled={submitting}>
              {submitting ? "Processing..." : "Complete payment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default SubscribeButton;
