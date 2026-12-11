
async function api(url, method = "GET", body) {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

function msg(id, text) {
  document.getElementById(id).textContent = text;
}

async function refreshAccount() {
  try {
    const d = await api("/api/me");
    document.getElementById("auth").classList.add("hidden");
    document.getElementById("signed").classList.remove("hidden");
    document.getElementById("who").textContent =
      `Signed in: ${d.user.email} | Free generations: ${d.user.free_generations_used}/2 | ${d.premiumActive ? "Premium Active" : "Free Plan"}`;
  } catch {
    document.getElementById("auth").classList.remove("hidden");
    document.getElementById("signed").classList.add("hidden");
  }
}

async function register() {
  try {
    await api("/api/register", "POST", {
      name: document.getElementById("name").value,
      email: document.getElementById("email").value,
      password: document.getElementById("password").value
    });
    msg("authmsg", "Account created successfully.");
    await refreshAccount();
  } catch (e) { msg("authmsg", e.message); }
}

async function login() {
  try {
    await api("/api/login", "POST", {
      email: document.getElementById("email").value,
      password: document.getElementById("password").value
    });
    msg("authmsg", "Login successful.");
    await refreshAccount();
  } catch (e) { msg("authmsg", e.message); }
}

async function logout() {
  try {
    await api("/api/logout", "POST", {});
    await refreshAccount();
  } catch (e) { msg("authmsg", e.message); }
}

async function generate() {
  try {
    const d = await api("/api/generate", "POST", {
      prompt: document.getElementById("prompt").value
    });
    document.getElementById("output").textContent =
      d.output + "\n\n" + d.notice;
    await refreshAccount();
  } catch (e) {
    document.getElementById("output").textContent = e.message;
  }
}

async function submitPayment() {
  try {
    const d = await api("/api/payment-requests", "POST", {
      transactionRef: document.getElementById("txn").value
    });
    msg("paymsg", d.message);
  } catch (e) { msg("paymsg", e.message); }
}

async function loadPayments() {
  const box = document.getElementById("adminlist");
  box.textContent = "Loading...";
  try {
    const d = await api("/api/admin/payment-requests");
    box.replaceChildren();

    d.requests.forEach(p => {
      const card = document.createElement("div");
      card.className = "card";

      const info = document.createElement("p");
      info.textContent =
        `${p.name} | ${p.email} | NPR ${p.amount_npr} | ${p.status} | ${p.transaction_ref}`;
      card.appendChild(info);

      if (p.status === "pending") {
        ["approve", "reject"].forEach(decision => {
          const btn = document.createElement("button");
          btn.textContent = decision === "approve" ? "Approve" : "Reject";
          btn.onclick = async () => {
            try {
              await api(`/api/admin/payment-requests/${p.id}/review`,
                "POST", { decision });
              await loadPayments();
              await refreshAccount();
            } catch (e) { alert(e.message); }
          };
          card.appendChild(btn);
        });
      }
      box.appendChild(card);
    });

    if (!d.requests.length) box.textContent = "No payment requests.";
  } catch (e) { box.textContent = e.message; }
}

document.addEventListener("DOMContentLoaded", refreshAccount);
  
