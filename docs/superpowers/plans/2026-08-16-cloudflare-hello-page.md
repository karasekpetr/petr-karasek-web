# Cloudflare Hello Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create a polished static hello-world photo-gallery landing page that Cloudflare Pages deploys automatically from GitHub.

**Architecture:** Cloudflare Pages serves dependency-free files from the repository root. A Node built-in test verifies the deploy entry point and essential page semantics without installing packages.

**Tech Stack:** HTML5, CSS, Node.js built-in test runner, Cloudflare Pages Git integration

## Global Constraints

- Keep the site framework-free and dependency-free.
- Use `index.html` as the Cloudflare Pages root entry point.
- Do not add credentials or production Cloudflare configuration.
- Preserve the future gallery, D1, R2, and admin architecture described in `AGENTS.md`.

---

### Task 1: Static Landing Page and Deployment Guide

**Files:**
- Create: `tests/page.test.mjs`
- Create: `index.html`
- Create: `styles.css`
- Modify: `README.md`

**Interfaces:**
- Consumes: Cloudflare Pages repository-root static output.
- Produces: `/index.html`, `/styles.css`, and `node --test` verification.

- [ ] **Step 1: Write the failing test**

Create a Node test that reads `index.html` and asserts a document title, `lang="en"`, stylesheet link, visible `Hello, world.`, gallery description, and one `h1`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test tests/page.test.mjs`
Expected: FAIL because `index.html` does not exist.

- [ ] **Step 3: Write minimal implementation**

Create semantic `index.html`, responsive `styles.css`, and README instructions specifying build command `exit 0` and output directory `/` for the existing Cloudflare Pages Git connection.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test tests/page.test.mjs`
Expected: PASS with one passing test and no failures.

- [ ] **Step 5: Verify repository output**

Run: `git diff --check` and inspect `git status --short`.
Expected: no whitespace errors; only intended new or modified files plus the pre-existing untracked `.idea/` directory.
