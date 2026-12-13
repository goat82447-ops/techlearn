"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { chromium } = require("playwright");
const { createServer } = require("../server");

async function openSite(t) {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === "win32" ? "msedge" : undefined),
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  return { page, base: `http://127.0.0.1:${server.address().port}` };
}

test("username/password signup creates a dashboard and enables cookie-session checkout without OTP or browser tokens", async t => {
  const { page, base } = await openSite(t);
  let signedIn = false;
  const payloads = [];
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const user = { id: "1c799ade-fcd8-4e78-b23e-639419384a18", username: "Learner", role: "student", hasPassword: true };
  await page.route("**/api/account-auth", route => {
    const body = route.request().postDataJSON();
    payloads.push(body);
    signedIn = true;
    return route.fulfill({ status: 201, json: { signedIn: true, user } });
  });
  await page.route("**/api/session", route => route.fulfill({
    json: { provider: "mongodb", signedIn, ...(signedIn ? { user, plan: "Free" } : {}) },
  }));
  await page.route("**/api/config", route => route.fulfill({ json: {
    authProvider: "mongodb", emailOtpEnabled: false, providers: { stripe: true },
    plans: { Go: 99, Pro: 199 }, paypalAmounts: {},
  } }));
  await page.route("**/api/checkout", route => {
    payloads.push(route.request().postDataJSON());
    assert.equal(route.request().headers().authorization, undefined);
    return route.fulfill({ status: 503, json: { error: "Test checkout remains pending." } });
  });
  await page.goto(`${base}/Account.html`);
  await page.locator("#password-signup-form:visible").waitFor();
  assert.equal(await page.locator("#otp-request-form, #local-admin-form").count(), 0);
  await page.locator("#signup-username").fill(user.username);
  await page.locator("#signup-password").fill("a memorable test passphrase");
  await page.locator("#password-signup-form button").click();
  await page.locator("#account-dashboard:not([hidden])").waitFor();
  assert.equal(await page.locator("#account-current-role").innerText(), "Student");
  assert.equal(await page.locator("#account-current-plan").innerText(), "Free");
  assert.equal(await page.locator("#account-admin").isVisible(), false);
  assert.equal(await page.locator("#account-paths a").getAttribute("href"), "Student-Plan.html");
  assert.equal(await page.evaluate(() => localStorage.getItem("visual-memory-lab.auth-session")), null);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(payloads, [
    { action: "signup", username: user.username, password: "a memorable test passphrase" },
  ]);
  await page.goto(`${base}/Membership.html?plan=Go`);
  await page.locator("#membership-buy:not([disabled])").waitFor();
  await page.locator("#membership-acknowledge").check();
  await page.locator("#membership-buy").click();
  await page.getByText("Test checkout remains pending.", { exact: true }).waitFor();
  assert.deepEqual(payloads.at(-1), { tier: "Go", provider: "stripe" });
  assert.deepEqual(errors, []);
});

test("database failure is visible without hiding Create account or falsely signing in", async t => {
  const { page, base } = await openSite(t);
  await page.route("**/api/account-auth", route => route.fulfill({
    status: 503, json: { error: "The server cannot connect to MongoDB." },
  }));
  await page.route("**/api/session", route => route.fulfill({ json: { provider: "mongodb", signedIn: false } }));
  await page.goto(`${base}/Account.html`);
  await page.locator("#password-signup-form:visible").waitFor();
  await page.locator("#signup-username").fill("Learner");
  await page.locator("#signup-password").fill("a memorable test passphrase");
  await page.locator("#password-signup-form button").click();
  await page.getByText("The server cannot connect to MongoDB.", { exact: true }).waitFor();
  assert.equal(await page.locator("#password-signup-form").isVisible(), true);
  assert.equal(await page.locator("#account-dashboard").isVisible(), false);
  assert.equal(await page.locator("#account-admin").isVisible(), false);
});

test("returning users log in with saved credentials and Sign out removes access", async t => {
  const { page, base } = await openSite(t);
  let signedIn = false;
  const user = { id: "1c799ade-fcd8-4e78-b23e-639419384a18", username: "Learner",
    role: "student", hasPassword: true };
  await page.route("**/api/account-auth", route => {
    const body = route.request().postDataJSON();
    assert.deepEqual(body, { action: "login", username: "Learner", password: "a memorable test passphrase" });
    signedIn = true;
    return route.fulfill({ json: { signedIn: true, user } });
  });
  await page.route("**/api/session", route => {
    if (route.request().method() === "DELETE") signedIn = false;
    return route.fulfill({ json: { provider: "mongodb", signedIn,
      ...(signedIn ? { user, plan: "Free" } : {}) } });
  });
  await page.goto(`${base}/Account.html`);
  await page.locator("#password-signup-form:visible").waitFor();
  await page.locator("#password-show-login").click();
  await page.locator("#login-username").fill("Learner");
  await page.locator("#login-password").fill("a memorable test passphrase");
  await page.locator("#password-login-form button").click();
  await page.locator("#account-dashboard:visible").waitFor();
  assert.equal(await page.locator("#account-current-role").innerText(), "Student");
  assert.equal(await page.locator("#account-current-plan").innerText(), "Free");
  assert.equal(await page.locator("#account-admin").isVisible(), false);
  assert.equal(await page.locator("#login-password").inputValue(), "");
  assert.match(await page.locator("#account-identity").innerText(), /Learner/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator("#account-sign-out").click();
  await page.locator("#password-account-panel:visible").waitFor();
  assert.equal(await page.locator("#account-dashboard").isVisible(), false);
  assert.equal(await page.locator("#account-admin").isVisible(), false);
});
