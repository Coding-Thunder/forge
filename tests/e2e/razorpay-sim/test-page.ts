// What: GET /sim/test-page: a tiny HTML page served by the simulator that loads /v1/checkout.js and opens Checkout for an order, for harness browser tests.
// Inputs: the order id and Checkout options built from the query string (key, amount, currency, name, description, email, contact, escape, autoOpen).
// Outputs: HTML; results land on window.__rzpSim ({ handlerCalls, failures, dismissals, errors }) and in a visible log.

export interface TestPageInput {
  orderId: string;
  options: Record<string, unknown>;
  autoOpen: boolean;
}

/** What the test page records on `window.__rzpSim`. */
export interface TestPageResults {
  handlerCalls: Array<{ razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }>;
  failures: Array<{
    error: {
      code: string;
      description: string;
      source: string;
      step: string;
      reason: string;
      metadata: { order_id: string; payment_id: string };
    };
  }>;
  dismissals: number;
  errors: string[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** JSON that is safe inside an inline <script> element. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

export function testPageHtml(input: TestPageInput): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:,">
<title>Razorpay simulator test page</title>
<style>
  body { margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #18181b; }
  h1 { font-size: 20px; margin: 0 0 8px; }
  pre { background: #f4f4f5; padding: 12px; border-radius: 6px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
  button { font: inherit; padding: 8px 12px; }
</style>
</head>
<body>
<main>
  <h1>Razorpay simulator test page</h1>
  <p>Order <code>${escapeHtml(input.orderId)}</code></p>
  <button type="button" id="open-checkout">Open checkout</button>
  <h2>Results</h2>
  <pre id="sim-log" aria-label="Checkout results"></pre>
</main>
<script src="/v1/checkout.js"></script>
<script>
(function () {
  var results = { handlerCalls: [], failures: [], dismissals: 0, errors: [] };
  window.__rzpSim = results;
  var log = document.getElementById("sim-log");
  function record(entry) {
    log.textContent += JSON.stringify(entry) + "\\n";
  }
  var options = ${scriptJson(input.options)};
  options.handler = function (response) {
    results.handlerCalls.push(response);
    record({ handler: response });
  };
  options.modal = Object.assign({}, options.modal || {}, {
    ondismiss: function () {
      results.dismissals += 1;
      record({ dismissed: results.dismissals });
    }
  });
  try {
    var rzp = new window.Razorpay(options);
    rzp.on("payment.failed", function (response) {
      results.failures.push(response);
      record({ failed: response });
    });
    document.getElementById("open-checkout").addEventListener("click", function () {
      rzp.open();
    });
    if (${input.autoOpen ? "true" : "false"}) rzp.open();
  } catch (error) {
    results.errors.push(String((error && error.message) || error));
    record({ error: String((error && error.message) || error) });
  }
})();
</script>
</body>
</html>
`;
}
