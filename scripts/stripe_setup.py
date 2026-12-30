"""Make wourkout's products, prices and billing page settings in Stripe. Safe to run again.

    STRIPE_SECRET_KEY=sk_test_... python scripts/stripe_setup.py
    STRIPE_SECRET_KEY=sk_test_... python scripts/stripe_setup.py \\
        --site https://workout.ceteasystems.org --secret-file ~/stripe-webhook-secret

The second form also tells Stripe to send this site its messages, and writes the signing secret
(STRIPE_WEBHOOK_SECRET) to the file, readable only by you. It is never printed.

To change a price, change it below and run this again. New gyms pay the new price; gyms already
paying stay on the price they signed up at until they change plan. A live key needs --live.
"""
import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import plans  # noqa: E402

CURRENCY = "cad"
# A month, in cents.
MONTHLY = {
    ("basic", 15): 1900, ("basic", 50): 4900, ("basic", 150): 8900,
    ("plus", 15): 2900, ("plus", 50): 6900, ("plus", 150): 11900,
}
EVENTS = [
    "checkout.session.completed", "customer.subscription.created", "customer.subscription.updated",
    "customer.subscription.deleted", "customer.subscription.paused", "customer.subscription.resumed",
]


def set_up(call, site: str = "") -> dict:
    """call(method, path, data) talks to Stripe. Returns the new webhook's secret, if one was made."""
    sold = []
    for (plan, size), cents in MONTHLY.items():
        key = plans.lookup_key(plan, size)
        name = f"wourkout {plan.title()}, up to {size} active athletes"
        meta = {"app": "wourkout", "plan": plan, "athletes": size}
        found = call("GET", "/v1/prices", {"lookup_keys": [key], "limit": 1}).get("data") or []
        price = found[0] if found else None
        if price and (price.get("unit_amount"), price.get("currency")) == (cents, CURRENCY):
            print(f"Already there: {name}")
        else:
            product = price["product"] if price else call("POST", "/v1/products", {"name": name, "metadata": meta})["id"]
            price = call("POST", "/v1/prices", {
                "product": product, "currency": CURRENCY, "unit_amount": cents, "recurring": {"interval": "month"},
                "tax_behavior": "exclusive", "lookup_key": key, "transfer_lookup_key": True, "metadata": meta,
            })
            print(f"Made: {name}, ${cents / 100:.2f} {CURRENCY.upper()} a month")
        sold.append({"product": price["product"], "prices": [price["id"]]})

    # The page where an admin changes plan, updates their card, or cancels.
    settings = {
        "features": {
            "subscription_update": {
                "enabled": True, "default_allowed_updates": ["price"], "proration_behavior": "create_prorations", "products": sold,
            },
            "subscription_cancel": {"enabled": True, "mode": "at_period_end"},
            "payment_method_update": {"enabled": True},
            "invoice_history": {"enabled": True},
            "customer_update": {"enabled": True, "allowed_updates": ["email", "address", "name", "tax_id"]},
        },
        "metadata": {"app": "wourkout"},
    }
    pages = call("GET", "/v1/billing_portal/configurations", {"active": True, "limit": 100}).get("data") or []
    ours = next((row["id"] for row in pages if (row.get("metadata") or {}).get("app") == "wourkout"), "")
    call("POST", "/v1/billing_portal/configurations" + (f"/{ours}" if ours else ""), settings)
    print("Billing page settings saved.")

    if not site:
        return {}
    url = site.rstrip("/") + "/api/stripe/webhook"
    hooks = call("GET", "/v1/webhook_endpoints", {"limit": 100}).get("data") or []
    if any(row.get("url") == url for row in hooks):
        print(f"Stripe already sends messages to {url}. Its secret is only given once, when it is made.")
        return {}
    made = call("POST", "/v1/webhook_endpoints", {"url": url, "enabled_events": EVENTS, "metadata": {"app": "wourkout"}})
    print(f"Stripe will send messages to {url}")
    return {"secret": made.get("secret") or ""}


def main() -> None:
    parser = argparse.ArgumentParser(description="Set up wourkout's plans in Stripe.")
    parser.add_argument("--site", default="", help="the site Stripe should send messages to")
    parser.add_argument("--secret-file", default="", help="a new file for the signing secret; needed with --site")
    parser.add_argument("--live", action="store_true", help="allow a live key")
    args = parser.parse_args()
    key = os.getenv("STRIPE_SECRET_KEY", "").strip()
    if not key:
        parser.error("set STRIPE_SECRET_KEY")
    if "_test_" not in key and not args.live:
        parser.error("this is a live key; add --live if you mean it")
    if args.site and not args.secret_file:
        parser.error("--site needs --secret-file, because Stripe gives the secret only once")
    # Opened first, so a secret given only once always has somewhere to go.
    out = os.open(os.path.expanduser(args.secret_file), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600) if args.site else None
    try:
        got = set_up(lambda method, path, data: plans.stripe(method, path, data, key=key), args.site)
    except plans.StripeRefused as exc:
        sys.exit(f"Stripe refused: {exc}")
    if out is not None:
        os.write(out, (got.get("secret") or "").encode())
        os.close(out)
        if got.get("secret"):
            print(f"The signing secret is in {args.secret_file}. Store it as STRIPE_WEBHOOK_SECRET, then delete the file.")


if __name__ == "__main__":
    main()
