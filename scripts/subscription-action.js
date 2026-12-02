"use strict";
(() => {
  const action = document.body.dataset.subscriptionAction;
  const form = document.querySelector("#subscription-form");
  const submit = document.querySelector("#subscription-submit");
  const status = document.querySelector("#subscription-status");
  const headline = document.querySelector("#action-title");
  const detail = document.querySelector("#action-description");
  const token = new URLSearchParams(window.location.search).get("token") || "";

  // Keep the single-use secret out of browser history, copied URLs and referrer headers.
  if (window.location.search) window.history.replaceState(null, "",window.location.pathname);
  if (!["confirm","unsubscribe"].includes(action) || !/^[a-f0-9]{64}$/.test(token)) {
    form.hidden = true;
    status.hidden = false;
    status.dataset.error = "true";
    status.textContent = "This link is missing or invalid. Open the original email link or request another confirmation email from our website.";
    return;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    submit.disabled = true;
    submit.textContent = action === "confirm" ? "Confirming…" : "Unsubscribing…";
    status.hidden = false;
    status.dataset.error = "false";
    status.textContent = "Securing your request…";

    try {
      const response = await fetch("https://api.pickpathshopping.com/api/subscription-action", {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        cache: "no-store",
        credentials: "omit",
        body: JSON.stringify({action, token})
      });
      const type = response.headers.get("content-type") || "";
      if (!type.includes("application/json")) throw new Error("Unexpected confirmation response");
      const result = await response.json();
      if (!result || typeof result.ok !== "boolean") throw new Error("Invalid confirmation response");
      if (!response.ok || !result.ok) {
        status.dataset.error = "true";
        status.textContent = result.message || "Unable to complete this request. Please try again.";
        if (["expired","used_or_missing","already_used","invalid"].includes(result.code)) {
          form.hidden = true;
        } else {
          submit.disabled = false;
          submit.textContent = action === "confirm" ? "Try confirming again" : "Try unsubscribing again";
        }
        return;
      }
      form.hidden = true;
      status.dataset.error = "false";
      headline.textContent = result.title || (action === "confirm" ? "Welcome to PickPath!" : "You are unsubscribed");
      detail.textContent = result.message || (action === "confirm" ? "Your email is confirmed." : "You will not receive more PickPath marketing emails.");
      status.textContent = action === "confirm" ? "Your subscription is confirmed." : "Your unsubscribe request is complete.";
    } catch {
      status.dataset.error = "true";
      status.textContent = "We couldn't reach the confirmation service. No success has been confirmed. Try again, or contact info@pickpathshopping.com.";
      submit.disabled = false;
      submit.textContent = "Try again";
    }
  });
})();
