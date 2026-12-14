// What: the browser script served at GET /v1/checkout.js: a stand-in for Razorpay Standard Checkout (window.Razorpay) that opens an accessible in-page test modal.
// Inputs: the simulator's public base URL (from the request's Host header), embedded into the script; at runtime the merchant's Checkout options.
// Outputs: JavaScript source. In the browser: new Razorpay(options), rzp.on("payment.failed"), rzp.open(), rzp.close(); calls to /v1/checkout/session and /v1/checkout/pay over CORS.

/**
 * The modal mirrors the parts of Razorpay Checkout an app relies on:
 * - `options.handler({ razorpay_payment_id, razorpay_order_id, razorpay_signature })` after a successful payment
 *   (the signature is made by the simulator with the key secret);
 * - `rzp.on("payment.failed", cb)` with `{ error: { code, description, source, step, reason, metadata } }`;
 *   the modal stays open so the customer can retry, as Razorpay does;
 * - `options.modal.ondismiss()` when the customer closes the modal (Close, Escape unless
 *   `options.modal.escape === false`) or leaves a payment pending;
 * - refusal (an error in the modal, no payment) when `options.key` is not the configured key or
 *   `options.amount` / `options.currency` differ from the order.
 *
 * It renders into an open shadow root (styles are isolated from the app; Playwright's role
 * locators pierce it). Not simulated: `callback_url`/`redirect` mode, payment methods, retries config.
 */
const SCRIPT = String.raw`/* FORGE Razorpay Checkout simulator. Test mode only; never served in production. */
(function () {
  "use strict";
  var SIM_BASE = __SIM_BASE__;
  var DIALOG_LABEL = "Razorpay test checkout (simulator)";
  var PAY_OUTCOMES = ["success", "fail", "invalid_signature", "pending"];
  if (window.Razorpay && window.Razorpay.__forgeSimulator === true) return;

  var CSS = [
    ":host{all:initial}",
    ".backdrop{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;",
    "background:rgba(17,17,20,.56);pointer-events:auto;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;",
    "color:#18181b;line-height:1.4;box-sizing:border-box}",
    ".dialog{box-sizing:border-box;width:100%;max-width:420px;max-height:calc(100vh - 32px);overflow-y:auto;background:#fff;",
    "border-radius:10px;box-shadow:0 20px 50px rgba(0,0,0,.3);padding:20px;outline:none}",
    ".badge{display:inline-block;margin:0;padding:2px 8px;border-radius:4px;background:#fff3e0;color:#8a4500;",
    "font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}",
    ".merchant{margin:12px 0 2px;font-size:16px;font-weight:600}",
    ".description{margin:0 0 6px;font-size:14px;color:#3f3f46;overflow-wrap:anywhere}",
    ".amount{margin:6px 0;font-size:26px;font-weight:700;font-variant-numeric:tabular-nums}",
    ".meta{margin:0 0 12px;font-size:12px;color:#71717a;overflow-wrap:anywhere}",
    ".alert{margin:0 0 12px;padding:8px 10px;border-radius:6px;background:#fdecea;color:#8c1d18;font-size:13px}",
    ".status{margin:0 0 8px;min-height:18px;font-size:13px;color:#52525b}",
    ".actions{display:grid;gap:8px}",
    "button{box-sizing:border-box;min-height:44px;margin:0;padding:10px 12px;border:1px solid #d4d4d8;border-radius:6px;",
    "background:#f4f4f5;color:#18181b;font:inherit;font-size:14px;font-weight:500;cursor:pointer;text-align:center}",
    "button.primary{background:#1d4ed8;border-color:#1d4ed8;color:#fff}",
    "button.ghost{background:#fff}",
    "button:disabled{opacity:.5;cursor:not-allowed}",
    "button:focus-visible{outline:3px solid #1d4ed8;outline-offset:2px}",
    "[hidden]{display:none!important}"
  ].join("");

  function formatAmount(minor, currency) {
    var code = currency || "INR";
    try {
      return new Intl.NumberFormat("en-IN", { style: "currency", currency: code }).format(minor / 100);
    } catch (error) {
      return code + " " + (minor / 100).toFixed(2);
    }
  }

  function post(path, body) {
    return fetch(SIM_BASE + path, {
      method: "POST",
      mode: "cors",
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (response) {
      return response.text().then(function (text) {
        var data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch (error) {
          data = null;
        }
        return { ok: response.ok, status: response.status, data: data };
      });
    });
  }

  function errorText(result) {
    if (result && result.data && result.data.error && result.data.error.description) return String(result.data.error.description);
    return "The Razorpay simulator returned an error (HTTP " + (result ? result.status : "?") + ").";
  }

  function make(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function later(callback) {
    window.setTimeout(callback, 0);
  }

  function Razorpay(options) {
    if (!(this instanceof Razorpay)) return new Razorpay(options);
    if (!options || typeof options !== "object") throw new Error("Razorpay: options must be an object");
    if (!options.key) throw new Error("Razorpay: No key passed (options.key is required)");
    this._options = options;
    this._listeners = {};
    this._ui = null;
    this._busy = false;
    this._blocked = false;
  }

  Razorpay.prototype.on = function (event, callback) {
    if (typeof callback === "function") {
      if (!this._listeners[event]) this._listeners[event] = [];
      this._listeners[event].push(callback);
    }
    return this;
  };

  Razorpay.prototype.open = function () {
    if (this._ui) return this;
    this._render();
    this._loadSession();
    return this;
  };

  Razorpay.prototype.close = function () {
    this._teardown();
    return this;
  };

  Razorpay.prototype._emit = function (event, payload) {
    var list = (this._listeners[event] || []).slice();
    for (var i = 0; i < list.length; i += 1) list[i](payload);
  };

  Razorpay.prototype._request = function () {
    var options = this._options;
    var prefill = options.prefill && typeof options.prefill === "object" ? options.prefill : {};
    var body = {
      key_id: String(options.key),
      order_id: options.order_id ? String(options.order_id) : "",
      email: prefill.email ? String(prefill.email) : null,
      contact: prefill.contact ? String(prefill.contact) : null,
      description: options.description ? String(options.description) : null,
      notes: options.notes && typeof options.notes === "object" ? options.notes : null
    };
    if (options.amount !== undefined && options.amount !== null && options.amount !== "") body.amount = options.amount;
    if (options.currency) body.currency = String(options.currency);
    return body;
  };

  Razorpay.prototype._render = function () {
    var self = this;
    var options = this._options;
    var host = document.createElement("div");
    host.setAttribute("data-razorpay-simulator", "");
    var root = host.attachShadow({ mode: "open" });
    var style = document.createElement("style");
    style.textContent = CSS;
    root.appendChild(style);

    var backdrop = make("div", "backdrop");
    var dialog = make("div", "dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-label", DIALOG_LABEL);
    dialog.setAttribute("tabindex", "-1");

    var amount = make("p", "amount", "Loading order…");
    var alertBox = make("div", "alert");
    alertBox.setAttribute("role", "alert");
    alertBox.hidden = true;
    var status = make("p", "status");
    status.setAttribute("role", "status");

    dialog.appendChild(make("p", "badge", "Test mode · Razorpay simulator"));
    dialog.appendChild(make("p", "merchant", options.name || "Merchant"));
    if (options.description) dialog.appendChild(make("p", "description", options.description));
    dialog.appendChild(amount);
    dialog.appendChild(make("p", "meta", options.order_id ? "Order " + options.order_id : "No order id"));
    dialog.appendChild(alertBox);
    dialog.appendChild(status);

    var actions = make("div", "actions");
    var buttons = {
      success: make("button", "primary", "Pay successfully"),
      fail: make("button", "", "Fail payment"),
      invalid_signature: make("button", "", "Pay with invalid signature"),
      pending: make("button", "", "Leave payment pending"),
      close: make("button", "ghost", "Close")
    };
    PAY_OUTCOMES.forEach(function (outcome) {
      var button = buttons[outcome];
      button.type = "button";
      button.disabled = true;
      button.setAttribute("data-outcome", outcome);
      button.addEventListener("click", function () {
        self._pay(outcome);
      });
      actions.appendChild(button);
    });
    buttons.close.type = "button";
    buttons.close.addEventListener("click", function () {
      self._dismiss();
    });
    actions.appendChild(buttons.close);
    dialog.appendChild(actions);
    backdrop.appendChild(dialog);
    root.appendChild(backdrop);

    // Like Razorpay's iframe, the modal keeps Escape and Tab to itself while it is open.
    var keydown = function (event) {
      if (!self._ui) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        var modal = options.modal || {};
        if (modal.escape !== false) self._dismiss();
        return;
      }
      if (event.key !== "Tab") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      var order = PAY_OUTCOMES.concat(["close"]).map(function (key) {
        return buttons[key];
      });
      var focusable = order.filter(function (button) {
        return !button.disabled;
      });
      if (focusable.length === 0) {
        dialog.focus();
        return;
      }
      var index = focusable.indexOf(root.activeElement);
      var next;
      if (event.shiftKey) next = index <= 0 ? focusable.length - 1 : index - 1;
      else next = index === -1 || index === focusable.length - 1 ? 0 : index + 1;
      focusable[next].focus();
    };
    window.addEventListener("keydown", keydown, true);

    this._ui = {
      host: host,
      root: root,
      dialog: dialog,
      amount: amount,
      alertBox: alertBox,
      status: status,
      buttons: buttons,
      keydown: keydown,
      previousFocus: document.activeElement,
      previousOverflow: document.documentElement.style.overflow
    };
    document.documentElement.style.overflow = "hidden";
    document.body.appendChild(host);
    dialog.focus();
  };

  Razorpay.prototype._setBusy = function (busy, message) {
    var ui = this._ui;
    if (!ui) return;
    this._busy = busy;
    var payDisabled = busy || this._blocked;
    PAY_OUTCOMES.forEach(function (outcome) {
      ui.buttons[outcome].disabled = payDisabled;
    });
    ui.status.textContent = message || "";
    ui.dialog.setAttribute("aria-busy", busy ? "true" : "false");
  };

  Razorpay.prototype._showError = function (message) {
    var ui = this._ui;
    if (!ui) return;
    ui.alertBox.textContent = message || "";
    ui.alertBox.hidden = !message;
  };

  Razorpay.prototype._refuse = function (message) {
    var ui = this._ui;
    if (!ui) return;
    this._blocked = true;
    ui.amount.textContent = "Payment not available";
    this._showError(message);
    this._setBusy(false, "");
    ui.buttons.close.focus();
  };

  Razorpay.prototype._loadSession = function () {
    var self = this;
    var ui = this._ui;
    this._setBusy(true, "Loading order…");
    post("/v1/checkout/session", this._request()).then(
      function (result) {
        if (self._ui !== ui) return;
        if (!result.ok || !result.data || !result.data.order) {
          self._refuse(errorText(result));
          return;
        }
        ui.amount.textContent = formatAmount(result.data.order.amount, result.data.order.currency);
        self._setBusy(false, "");
        ui.buttons.success.focus();
      },
      function () {
        if (self._ui !== ui) return;
        self._refuse("Could not reach the Razorpay simulator at " + SIM_BASE + ".");
      }
    );
  };

  Razorpay.prototype._pay = function (outcome) {
    var self = this;
    var ui = this._ui;
    if (!ui || this._busy || this._blocked) return;
    this._showError("");
    this._setBusy(true, "Processing payment…");
    var body = this._request();
    body.outcome = outcome;
    post("/v1/checkout/pay", body).then(
      function (result) {
        if (self._ui !== ui) return;
        var data = result.data || {};
        if (!result.ok) {
          if (result.status < 500) {
            self._refuse(errorText(result));
          } else {
            self._setBusy(false, "");
            self._showError(errorText(result));
            ui.buttons[outcome].focus();
          }
          return;
        }
        if (data.outcome === "success" || data.outcome === "invalid_signature") {
          var response = {
            razorpay_payment_id: data.razorpay_payment_id,
            razorpay_order_id: data.razorpay_order_id,
            razorpay_signature: data.razorpay_signature
          };
          self._teardown();
          if (typeof self._options.handler === "function") {
            later(function () {
              self._options.handler(response);
            });
          }
          return;
        }
        if (data.outcome === "fail") {
          var failure = { error: data.error };
          self._setBusy(false, "");
          self._showError("Payment failed: " + data.error.description + " You can try again or close this window.");
          ui.buttons[outcome].focus();
          later(function () {
            self._emit("payment.failed", failure);
          });
          return;
        }
        if (data.outcome === "pending") {
          self._teardown();
          later(function () {
            self._callDismiss();
          });
        }
      },
      function () {
        if (self._ui !== ui) return;
        self._setBusy(false, "");
        self._showError("Could not reach the Razorpay simulator. Try again.");
        ui.buttons[outcome].focus();
      }
    );
  };

  Razorpay.prototype._dismiss = function () {
    if (!this._ui) return;
    var self = this;
    this._teardown();
    later(function () {
      self._callDismiss();
    });
  };

  Razorpay.prototype._callDismiss = function () {
    var modal = this._options.modal || {};
    if (typeof modal.ondismiss === "function") modal.ondismiss();
  };

  Razorpay.prototype._teardown = function () {
    var ui = this._ui;
    if (!ui) return;
    this._ui = null;
    this._busy = false;
    this._blocked = false;
    window.removeEventListener("keydown", ui.keydown, true);
    if (ui.host.parentNode) ui.host.parentNode.removeChild(ui.host);
    document.documentElement.style.overflow = ui.previousOverflow;
    var previous = ui.previousFocus;
    if (previous && typeof previous.focus === "function" && document.contains(previous)) previous.focus();
  };

  Razorpay.__forgeSimulator = true;
  Razorpay.simulatorBaseUrl = SIM_BASE;
  window.Razorpay = Razorpay;
})();
`;

/** Accepts only plain `host[:port]` values from the Host header before they are embedded in the script. */
export function simulatorBaseUrl(hostHeader: string | undefined, fallbackHost: string): string {
  const host = hostHeader && /^[A-Za-z0-9.\-[\]:]+$/.test(hostHeader) ? hostHeader : fallbackHost;
  return `http://${host}`;
}

/** The checkout.js source with the simulator's base URL embedded (JSON-encoded, so it is always a string literal). */
export function checkoutScript(baseUrl: string): string {
  return SCRIPT.replace("__SIM_BASE__", JSON.stringify(baseUrl).replace(/</g, "\\u003c"));
}
