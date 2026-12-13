"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { chromium } = require("playwright");
const { createServer } = require("../server");
const { openNavigation } = require("./helpers/navigation");

const siteRoot = path.join(__dirname, "..");

async function openSite(t, options = {}) {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === "win32" ? "msedge" : undefined),
  });
  t.after(() => browser.close());
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  return { page, context, base: `http://127.0.0.1:${server.address().port}` };
}

test("all website sections share the same header and mark their own destination", async t => {
  const { page, base } = await openSite(t);
  const errors = [];
  page.on("pageerror", error => errors.push(`${page.url()}: ${error.message}`));
  let destinations;
  for (const file of ["index.html", "Subject-QA.html", "AI-Interview.html", "Courses.html", "Concepts.html",
    "Membership.html", "Subjects.html", "Student-Plan.html", "Expert-Plan.html", "Company-Interviews.html",
    "Interview-Preparation.html", "My-Learning.html", "React-Machine-Coding.html", "Coaching.html",
    "DSA.html", "C%23Dotnet.html", "System-Design.html", "Privacy.html", "Fullstack-Angular-Dotnet.html",
    "Account.html", "Purchase.html", "Contact.html", "Terms.html", "Refund.html", "Newsletter.html",
    "Masterclass.html", "Feedback.html"]) {
    const response = await page.goto(`${base}/${file}`);
    assert.equal(response.status(), 200, file);
    const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
    assert.equal(await nav.count(), 1, file);
    assert.equal(await page.locator("[data-site-header]").count(), 1, file);
    assert.equal(await page.locator("[data-site-footer]").count(), 1, file);
    const links = await nav.locator("a").evaluateAll(items => items.map(item => item.getAttribute("href")));
    if (!destinations) destinations = links;
    else assert.deepEqual(links, destinations, file);
    const current = nav.locator('a[aria-current="page"]');
    if (await current.count()) assert.equal(await current.getAttribute("href"), `/${file}`, file);
    if (file !== "index.html") assert.equal(await page.getByRole("navigation", { name: "Breadcrumb" }).count(), 1, file);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, file);
  }
  await page.goto(base);
  const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
  await nav.locator("summary").filter({ hasText: "Practice" }).click();
  await nav.getByRole("link", { name: "AI Interview practice", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/AI-Interview.html");
  await page.locator("#start").waitFor();
  assert.equal(await page.locator("#interview-subjects, #course-topics, #concept-results").count(), 0);
  await nav.locator("summary").filter({ hasText: "Practice" }).click();
  await nav.getByRole("link", { name: "Interview Q&A", exact: true }).click();
  await page.locator("#interview-subjects .interview-topic-link").first().waitFor();
  assert.equal(new URL(page.url()).pathname, "/Subject-QA.html");
  assert.equal(await page.locator("#start, #dsa-compiler, #concept-results").count(), 0);
  assert.equal(await page.locator("[data-learning-sections]").count(), 0);
  await nav.locator("summary").filter({ hasText: "Practice" }).click();
  await nav.getByRole("link", { name: "AI Interview practice", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/AI-Interview.html");
  assert.deepEqual(errors, []);
});

test("all pages keep consistent content gutters on mobile and desktop", async t => {
  const { page, base } = await openSite(t);
  const files = fs.readdirSync(siteRoot).filter(file => file.toLowerCase().endsWith(".html")).sort();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const file of files) {
      const response = await page.goto(`${base}/${encodeURIComponent(file)}`, { waitUntil: "domcontentloaded" });
      assert.equal(response.status(), 200, file);
      const layout = await page.evaluate(() => {
        const content = document.querySelector("body > main, body > .page, body > .container");
        if (!content) return { scrollWidth: document.documentElement.scrollWidth };
        const bounds = content.getBoundingClientRect();
        return {
          left: bounds.left,
          right: innerWidth - bounds.right,
          scrollWidth: document.documentElement.scrollWidth,
        };
      });
      assert.ok(layout.scrollWidth <= width, `${file} overflows at ${width}px`);
      if (layout.left !== undefined) {
        assert.ok(layout.left >= 20, `${file} has less than 20px left gutter at ${width}px`);
        assert.ok(layout.right >= 20, `${file} has less than 20px right gutter at ${width}px`);
      }
    }
  }
});

test("desktop navigation keeps search, plans, and account easy to reach", async t => {
  const { page, base } = await openSite(t, { viewport: { width: 1280, height: 900 } });
  await page.goto(base);
  const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
  const search = nav.getByRole("search", { name: "Search learning topics" });
  assert.equal(await search.isVisible(), true);
  await search.getByRole("searchbox", { name: "Search learning topics" }).fill("Angular");
  await search.getByRole("button", { name: "Search", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/Subjects.html");
  assert.equal(new URL(page.url()).searchParams.get("q"), "Angular");
  await nav.getByRole("link", { name: "Plans & pricing", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/Membership.html");
  await nav.getByRole("link", { name: "Account / sign in", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/Account.html");
});

test("mobile navigation supports keyboard dismissal, history, resizing, and separate destinations", async t => {
  const { page, base } = await openSite(t, { viewport: { width: 390, height: 844 } });
  await page.goto(base);
  const toggle = page.getByRole("button", { name: "Menu", exact: true });
  const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
  assert.equal(await nav.isVisible(), false);
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-expanded"), "true");
  await toggle.press("Tab");
  assert.equal(await nav.getByRole("searchbox", { name: "Search learning topics" })
    .evaluate(node => node === document.activeElement), true);
  const summary = nav.locator(".site-nav-group > summary").filter({ hasText: "Practice" });
  await summary.click();
  await summary.press("Escape");
  assert.equal(await summary.evaluate(node => node.parentElement.open), false);
  assert.equal(await summary.evaluate(node => node === document.activeElement), true);
  await summary.press("Escape");
  assert.equal(await nav.isVisible(), false);
  assert.equal(await toggle.evaluate(node => node === document.activeElement), true);
  await toggle.click();
  await summary.click();
  await nav.getByRole("link", { name: "AI Interview practice", exact: true }).click();
  await page.locator("#start").waitFor();
  assert.equal(await nav.isVisible(), false);
  await toggle.click();
  await summary.click();
  await nav.getByRole("link", { name: "Company Interviews", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/Company-Interviews.html");
  await page.goBack();
  assert.equal(new URL(page.url()).pathname, "/AI-Interview.html");
  assert.equal(await nav.isVisible(), false);
  for (const width of [320, 768, 1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForFunction(() => {
      const button = document.querySelector(".site-menu-toggle");
      return button.hidden === (innerWidth > 1100);
    });

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, String(width));
    if (width <= 1100) {
      await toggle.click();
      assert.equal(await nav.isVisible(), true);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await toggle.press("Escape");
    }
  }
  await toggle.click();
  await nav.getByRole("link", { name: "Plans & pricing", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/Membership.html");
  assert.match(await page.locator("main").innerText(), /199/);
});

test("mobile menu offers topic search and direct learning/account destinations", async t => {
  const { page, base } = await openSite(t, { viewport: { width: 390, height: 844 } });
  await page.goto(base);
  const toggle = page.getByRole("button", { name: "Menu", exact: true });
  await toggle.click();
  const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
  await nav.getByRole("searchbox", { name: "Search learning topics" }).fill("Angular");
  await nav.getByRole("button", { name: "Search", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/Subjects.html");
  assert.equal(new URL(page.url()).searchParams.get("q"), "Angular");
  await toggle.click();
  await nav.locator("summary").filter({ hasText: "Learn" }).click();
  await nav.getByRole("link", { name: "My Learning dashboard", exact: true }).waitFor();
  assert.equal(await nav.getByRole("link", { name: "Browse topics", exact: true }).count(), 1);
  await nav.getByRole("link", { name: "Account / sign in", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("navigation remains usable without JavaScript, including protected preview pages", async t => {
  const { page, base } = await openSite(t, { javaScriptEnabled: false, viewport: { width: 390, height: 844 } });
  await page.goto(base);
  const nav = page.getByRole("navigation", { name: "Main navigation", exact: true });
  assert.equal(await nav.isVisible(), true);
  await nav.locator("summary").filter({ hasText: "Practice" }).click();
  await nav.getByRole("link", { name: "AI Interview practice", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/AI-Interview.html");
  await nav.locator("summary").filter({ hasText: "Practice" }).click();
  await nav.getByRole("link", { name: "DSA + Compiler", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/DSA.html");
  assert.equal(await page.locator(".guide-pro-placeholder").count() > 0, true);
  await (await openNavigation(page, "Learn")).getByRole("link", { name: "Courses NEW", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/Courses.html");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});

test("home search opens filtered topics and interview sidebar switches topics without a page reload", async t => {
  const { page, base } = await openSite(t);
  await page.goto(base);
  await page.getByRole("search", { name: "Find a learning topic" }).getByRole("searchbox").fill("Angular");
  await page.getByRole("button", { name: "Find topics", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/Subjects.html");
  assert.equal(new URL(page.url()).searchParams.get("q"), "Angular");
  assert.equal(await page.locator('[name="query"]').inputValue(), "Angular");
  await page.locator("#catalog-results .offering-card").first().waitFor();
  await page.goto(`${base}/Subject-QA.html?topic=SQL`);
  await page.locator("#subject-qa-results .qa-card").first().waitFor();
  await page.evaluate(() => { window.navigationMarker = "same-document"; });
  const search = page.getByRole("searchbox", { name: "Find a topic", exact: true });
  await search.fill("Angular");
  assert.equal(await page.locator(".interview-topic-link:visible").count(), 1);
  await page.locator('[data-interview-subject="Angular"]').click();
  await page.getByRole("heading", { name: "Angular Interview Q&A", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.navigationMarker), "same-document");
  assert.equal(await page.locator('#interview-directory').getAttribute("open"), "");
  assert.equal(await page.locator(".interview-topic-link[aria-current=page]").getAttribute("data-interview-subject"), "Angular");
  assert.equal(await page.locator("[data-learning-topic]").getAttribute("data-learning-course"), "angular-qa");
  await page.goBack();
  await page.getByRole("heading", { name: "SQL Interview Q&A", exact: true }).waitFor();
  assert.equal(await page.locator("[data-learning-topic]").getAttribute("data-learning-course"), "sql-qa");
  await search.fill("not-a-topic");
  await page.getByText("No topics match. Try another search.", { exact: true }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${base}/Subject-QA.html?topic=Angular`);
  await page.getByRole("heading", { name: "Angular Interview Q&A", exact: true }).waitFor();
  assert.equal(await page.locator("#interview-directory").getAttribute("open"), null);
  await page.locator("#interview-directory > summary").click();
  await page.locator('[data-interview-subject="SQL"]').click();
  await page.getByRole("heading", { name: "SQL Interview Q&A", exact: true }).waitFor();
  assert.equal(await page.locator("#interview-directory").getAttribute("open"), null);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
});
