import { expect, test, type Page } from "@playwright/test";

function formatLocalDate(daysOffset = 0): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + daysOffset);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

async function setupMockProgressDb(page: Page) {
  const today = formatLocalDate(0);
  let state = {
    user_id: "user-123",
    coins: 0,
    streak_days: 0,
    last_streak_date: null as string | null,
    first_login_date: today,
    last_active_date: null as string | null,
    current_date: today,
    solved_today: 0,
    daily_goal: 30,
    daily_history: {} as Record<string, number>,
    last_opened_chapter: null as { subject: string; chapter: string } | null,
    attempts: {} as Record<
      string,
      {
        questionId: string;
        subject: string;
        chapter: string;
        selectedAnswer: string;
        isCorrect: boolean;
        updatedAt: string;
      }
    >,
    bookmarks: {} as Record<string, boolean>,
    test_history: [] as Array<{
      id: string;
      subject: string;
      chapter: string;
      attemptedCount: number;
      correctCount: number;
      totalCount: number;
      completedAt: string;
    }>,
  };

  const questionCorrectMap: Record<string, string> = {};
  const questionList: Array<{
    id: string;
    year: number;
    question_type: string;
    correct_option: string;
  }> = [];

  page.on("response", async (res) => {
    if (res.url().includes("/api/questions?") && res.status() === 200) {
      try {
        const json = (await res.json()) as {
          items?: Array<{
            id: string;
            year: number;
            question_type: string;
            correct_option: string;
          }>;
        };
        for (const item of json.items ?? []) {
          questionCorrectMap[item.id] = item.correct_option;
          if (!questionList.some((existing) => existing.id === item.id)) {
            questionList.push(item);
          }
        }
      } catch {
        // Ignore parse failures on aborted requests
      }
    }
  });

  await page.route("**/api/progress**", async (route) => {
    const reqUrl = new URL(route.request().url());
    const path = reqUrl.pathname;
    if (path === "/api/progress" && route.request().method() === "GET") {
      const reqToday = reqUrl.searchParams.get("today_key") || state.current_date;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ...state,
          current_date: reqToday,
          solved_today: state.daily_history[reqToday] ?? state.solved_today,
        }),
      });
      return;
    }

    if (path === "/api/progress/daily-goal") {
      const payload = route.request().postDataJSON() as { daily_goal?: number };
      state.daily_goal = Math.max(5, Math.min(200, Number(payload.daily_goal ?? 30)));
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(state),
      });
      return;
    }

    if (path === "/api/progress/attempt") {
      const payload = route.request().postDataJSON() as {
        question_id: string;
        selected_answer: string;
        today_key?: string;
      };
      const reqToday = payload.today_key || state.current_date;
      const cleaned = payload.selected_answer.trim();
      const expected = questionCorrectMap[payload.question_id] ?? "B";
      const isCorrect = cleaned.toLowerCase() === expected.trim().toLowerCase();
      const prev = state.attempts[payload.question_id];
      const wasCorrect = Boolean(prev?.isCorrect);

      state.attempts[payload.question_id] = {
        questionId: payload.question_id,
        subject: "Physics",
        chapter: "Electrostatics",
        selectedAnswer: cleaned,
        isCorrect,
        updatedAt: new Date().toISOString(),
      };

      let coinsAwarded = 0;
      let streakIncreased = false;
      if (isCorrect && !wasCorrect) {
        coinsAwarded = 5;
        state.coins += 5;
        const nextToday = (state.daily_history[reqToday] ?? 0) + 1;
        state.daily_history[reqToday] = nextToday;
        state.solved_today = nextToday;
        state.current_date = reqToday;
        state.last_active_date = reqToday;
        if (state.last_streak_date !== reqToday) {
          state.streak_days += 1;
          state.last_streak_date = reqToday;
          streakIncreased = true;
        }
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          is_correct: isCorrect,
          coins_awarded: coinsAwarded,
          streak_increased: streakIncreased,
          progress: state,
        }),
      });
      return;
    }

    if (path === "/api/progress/bookmark") {
      const payload = route.request().postDataJSON() as { question_id: string };
      const next = !state.bookmarks[payload.question_id];
      if (next) state.bookmarks[payload.question_id] = true;
      else delete state.bookmarks[payload.question_id];
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ bookmarked: next, progress: state }),
      });
      return;
    }

    if (path === "/api/progress/last-chapter") {
      const payload = route.request().postDataJSON() as { subject: string; chapter: string };
      state.last_opened_chapter = { subject: payload.subject, chapter: payload.chapter };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ saved: true }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(state),
    });
  });

  return {
    getState: () => state,
    getSortedQuestions: () => [...questionList].sort((a, b) => b.year - a.year),
    setState: (patch: Partial<typeof state>) => {
      state = { ...state, ...patch };
    },
  };
}

test.describe("Landing Page & Archery Target Loader", () => {
  test("plays archery loader, strikes 10 black point, and reveals landing page", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto("/");

    const loader = page.getByTestId("archery-loader");
    await expect(loader).toBeVisible();
    await expect(loader).toHaveAttribute("data-phase", "loading");

    // Wait for sudden arrow impact on the black bullseye center
    await expect(loader).toHaveAttribute("data-phase", "impact", { timeout: 5000 });
    await expect(page.getByTestId("archery-arrow")).toBeVisible();

    // Target glides from center to the left side of the hero section
    await expect(loader).toHaveAttribute("data-phase", "docking", { timeout: 5000 });

    // Loader finishes cleanly and hands off to the docked left-side target logo
    await expect(loader).toBeHidden({ timeout: 5000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("hero-login-button")).toBeVisible();
    await expect(page.getByTestId("landing-content")).toHaveAttribute("aria-hidden", "false");

    const leftBrand = page.getByTestId("brand-logo-left");
    await expect(leftBrand).toBeVisible();
    await expect(leftBrand).toContainText("Rank Up");

    const nav = page.getByRole("navigation", { name: "Primary navigation" });
    for (const label of ["Explore", "Community", "Products", "Resources", "Pricing"]) {
      await expect(nav.getByRole("link", { name: label, exact: true })).toBeVisible();
    }
    await expect(
      page.getByTestId("header-cta-right").getByRole("link", { name: /Login/i })
    ).toBeVisible();

    // Hovering Explore keeps the bar compact without opening the removed drawer
    await nav.getByRole("link", { name: "Explore", exact: true }).hover();
    await expect(page.getByTestId("explore-notch-drawer")).toHaveCount(0);

    // Scrolling down morphs smoothly into the floating white pill bar with Login
    await page.mouse.wheel(0, 620);
    await expect.poll(async () => page.evaluate(() => window.scrollY)).toBeGreaterThan(60);
    const scrolledNav = page.getByTestId("scrolled-navbar");
    await expect(scrolledNav).toBeVisible();
    await expect(scrolledNav).toHaveAttribute("aria-hidden", "false");
    await expect(scrolledNav.getByRole("link", { name: /Login/i })).toBeVisible();

    // Clicking the scrolled logo smoothly glides back to #top via Lenis and restores the notch navbar
    await scrolledNav.getByRole("link", { name: "Rank Up home" }).click();
    await expect.poll(async () => page.evaluate(() => window.scrollY)).toBeLessThan(10);
    await expect(scrolledNav).toBeHidden();
    await expect(nav).toBeVisible();

    // Scrolling past the hero section hides the floating navbar completely
    await page.mouse.wheel(0, 1100);
    await expect.poll(async () => page.evaluate(() => window.scrollY)).toBeGreaterThan(720);
    await expect(scrolledNav).toBeHidden();
    await expect(nav).toBeHidden();

    // All 7 original exam logos render cleanly inside the dark showcase section
    const examTrack = page.getByTestId("exam-logos-track");
    await expect(examTrack).toBeAttached();
    const examLogos = examTrack.locator("img");
    await expect(examLogos).toHaveCount(7);
    await expect
      .poll(async () =>
        examLogos.evaluateAll((imgs) =>
          imgs.every(
            (img) =>
              (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0
          )
        )
      )
      .toBe(true);

    // Replay Archery Intro action is removed from footer
    await expect(page.getByRole("button", { name: /Replay Archery Intro/i })).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
  });

  test("scrolls arrow from left archer straight into right target board", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Skip intro" }).click();

    const archerSection = page.getByTestId("waitlist-archer-section");
    await expect(archerSection).toBeVisible();
    await expect(page.getByTestId("waitlist-arrow")).toBeAttached();
    const hitMessage = page.getByTestId("waitlist-hit-message");
    await expect(hitMessage).toHaveAttribute("aria-hidden", "true");

    // Scroll to the bottom of the archer runway so the arrow hits the target
    await archerSection.evaluate((el) => {
      const top =
        el.getBoundingClientRect().top + window.scrollY + el.scrollHeight - window.innerHeight;
      window.scrollTo({ top, behavior: "instant" });
    });

    await expect(archerSection).toHaveAttribute("data-struck", "true");
    await expect(hitMessage).toHaveAttribute("aria-hidden", "false");
    await expect(hitMessage.getByText(/Turn weak topics/i)).toBeVisible();
    await expect(hitMessage.getByRole("link", { name: /Start practicing/i })).toBeVisible();

    // Verify the 4-card stack (Practice, Trick Bits, Friends & AI Agent, Gamification) renders cleanly
    await expect(page.getByTestId("stack-card-practice")).toBeAttached();
    await expect(page.getByTestId("stack-card-trick-bits")).toBeAttached();
    await expect(page.getByTestId("stack-card-ai-friends")).toBeAttached();
    await expect(page.getByTestId("stack-card-gamification")).toBeAttached();

    // Scroll to footer top first — oversized Practice wordmark stays hidden before reaching it
    const footerWordmark = page.getByTestId("footer-wordmark");
    await page.locator("footer").scrollIntoViewIfNeeded();
    await expect
      .poll(async () =>
        footerWordmark.evaluate((el) => Number.parseFloat(getComputedStyle(el).opacity || "0"))
      )
      .toBeLessThan(0.15);

    // Scroll to footer bottom and confirm the archery arc & Practice wordmark reveal smoothly
    await page.evaluate(() => {
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
    });
    await expect(page.getByTestId("footer-archery-arc")).toBeAttached();
    await expect(footerWordmark).toContainText("Rank Up");
    await expect
      .poll(async () =>
        footerWordmark.evaluate((el) => Number.parseFloat(getComputedStyle(el).opacity || "0"))
      )
      .toBeGreaterThan(0.75);
  });

  test("renders cleanly on 390x844 mobile viewport with zero horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.getByRole("button", { name: "Skip intro" }).click();

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByTestId("hero-login-button")).toBeVisible();

    const menuButton = page.getByRole("button", { name: "Open navigation menu" }).first();
    await expect(menuButton).toBeVisible();
    await menuButton.click();
    await expect(page.getByTestId("mobile-nav-drawer")).toBeVisible();
    await page.getByRole("button", { name: "Close navigation menu" }).first().click();
    await expect(page.getByTestId("mobile-nav-drawer")).toBeHidden();

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasHorizontalOverflow).toBe(false);

    const archerSection = page.getByTestId("waitlist-archer-section");
    await archerSection.evaluate((el) => {
      const top =
        el.getBoundingClientRect().top + window.scrollY + el.scrollHeight - window.innerHeight;
      window.scrollTo({ top, behavior: "instant" });
    });
    await expect(archerSection).toHaveAttribute("data-struck", "true");
    await expect(page.getByTestId("waitlist-hit-message")).toHaveAttribute("aria-hidden", "false");

    const gamificationCard = page.getByTestId("stack-card-gamification");
    await gamificationCard.scrollIntoViewIfNeeded();
    await expect(page.getByTestId("gamification-podium")).toBeVisible();
    await expect(page.getByTestId("podium-place-1")).toContainText("You");
    await expect(page.getByTestId("podium-place-2")).toContainText("Ibrahim");
    await expect(page.getByTestId("podium-place-3")).toContainText("Eesha");

    const hasOverflowAfterScroll = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasOverflowAfterScroll).toBe(false);
  });

  test("walks through Google, Mobile Number, and Magenta onboarding steps into clean /practice page", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Skip intro" }).click();

    await page.getByTestId("header-cta-right").getByRole("link", { name: /Login/i }).click();
    await expect(page).toHaveURL(/\/login$/);

    const loginPage = page.getByTestId("login-page");
    await expect(loginPage).toBeVisible();
    const bgColor = await loginPage.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bgColor).toBe("rgb(29, 29, 29)");

    const progressMock = await setupMockProgressDb(page);

    let googleSignedIn = false;
    await page.route("**/api/auth/google/login", async (route) => {
      googleSignedIn = true;
      await route.fulfill({
        status: 302,
        headers: { Location: "/login?auth=google" },
      });
    });
    await page.route("**/api/auth/me", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          googleSignedIn
            ? {
                authenticated: true,
                user: {
                  email: "ibrahim@example.com",
                  name: "Rank Up Student",
                  phone_verified: false,
                },
              }
            : { authenticated: false, user: null }
        ),
      });
    });
    await page.route("**/api/auth/profile", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ saved: true }),
      });
    });
    await page.route("**/api/auth/send-otp", async (route) => {
      const payload = route.request().postDataJSON() as { phone?: string };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          sent: true,
          message: `OTP is sent to your WhatsApp (+91 ${payload.phone ?? ""}).`,
          expires_in_seconds: 300,
        }),
      });
    });
    await page.route("**/api/auth/verify-otp", async (route) => {
      const payload = route.request().postDataJSON() as { phone?: string; otp?: string };
      if (payload.otp === "123456") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ verified: true, phone: `91${payload.phone ?? ""}` }),
        });
      } else {
        await route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({
            detail: "Invalid OTP. Please check your WhatsApp and try again.",
          }),
        });
      }
    });

    // Step A: Google Logo with orbiting Exam Icons + Login with Google button
    const orbit = page.getByTestId("google-exam-orbit");
    await expect(orbit).toBeVisible();
    await expect(orbit.locator("img")).toHaveCount(7);
    await page.getByTestId("continue-google-btn").click();

    // Step B: Mobile number login + OTP verification revealed below number
    await expect(page.getByTestId("otp-section")).toBeHidden();
    await page.getByTestId("mobile-number-input").fill("9876543210");
    await expect(page.getByTestId("otp-section")).toBeVisible();
    await expect(page.getByTestId("otp-section")).toContainText(/Rank Up/i);
    await expect(page.getByTestId("otp-section")).toContainText(/OTP is sent to your WhatsApp/i);
    for (let idx = 0; idx < 6; idx++) {
      await page.getByTestId(`otp-input-${idx}`).fill("9");
    }
    await page.getByRole("button", { name: /Login with Mobile Number/i }).click();
    await expect(page.getByTestId("otp-error")).toContainText(/Invalid OTP/i);

    for (let idx = 0; idx < 6; idx++) {
      await page.getByTestId(`otp-input-${idx}`).fill(`${idx + 1}`);
    }
    await page.getByRole("button", { name: /Login with Mobile Number/i }).click();

    // Onboarding Step 1: Preparing for (magenta progress bar)
    const activeBar = page.getByTestId("onboarding-progress").locator('[data-active="true"]');
    await expect(activeBar).toHaveCount(1);
    const barColor = await activeBar.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(barColor).toBe("rgb(230, 0, 153)");
    await expect(page.getByRole("heading", { name: "What are you preparing for?" })).toBeVisible();
    await loginPage.getByRole("button", { name: "Next", exact: true }).click();

    // Onboarding Step 2: Which class
    await expect(page.getByRole("heading", { name: "Which class are you in?" })).toBeVisible();
    await page.getByRole("radio", { name: "Class 12" }).click();
    await loginPage.getByRole("button", { name: "Next", exact: true }).click();

    // Onboarding Step 3: Exam year
    await expect(
      page.getByRole("heading", { name: "In which year you are appearing for exam?" })
    ).toBeVisible();
    await page.getByRole("radio", { name: "2028" }).click();
    await loginPage.getByRole("button", { name: "Next", exact: true }).click();

    // Onboarding Step 4: Pick exams (select BITSAT first, then JEE Main)
    await expect(
      page.getByRole("heading", { name: "Pick the exams you're preparing for" })
    ).toBeVisible();
    await page.getByRole("button", { name: /BITSAT/i }).click();
    await page.getByRole("button", { name: /JEE Main/i }).click();
    await loginPage.getByRole("button", { name: "Next", exact: true }).click();

    // Onboarding Step 5: Name & Complete Profile
    await expect(page.getByRole("heading", { name: "What's your name?" })).toBeVisible();
    await page.getByTestId("onboarding-name-input").fill("Ibrahim");
    await page.getByRole("button", { name: "Complete Profile" }).click();

    const idCard = page.getByTestId("student-id-card");
    await expect(idCard).toBeVisible();
    await expect(idCard).toContainText("Ibrahim");
    await expect(idCard).toContainText("@ibrahim");
    await expect(idCard).toContainText("Class 12");
    await expect(idCard).toContainText("2028");
    await expect(idCard).toContainText("Engineering");
    await expect(idCard).not.toContainText("Streak");
    await expect(idCard).not.toContainText("Coins");
    await page.getByRole("link", { name: /Start Practicing/i }).click();
    await expect(page).toHaveURL(/\/practice$/);
    const practicePage = page.getByTestId("practice-page");
    await expect(practicePage).toBeVisible();
    const firstHighFiveModal = page.getByTestId("login-high-five-modal");
    await expect(firstHighFiveModal).toBeVisible();
    await firstHighFiveModal.getByRole("button", { name: "Let's Go" }).click();
    await expect(firstHighFiveModal).toBeHidden();
    await expect(practicePage.getByText("Your daily goal")).toBeVisible();
    await expect(practicePage.getByTestId("practice-coins-badge")).toContainText("0");

    const dailyGoalSection = practicePage.getByTestId("daily-goal-section");
    const mascotBadge = dailyGoalSection.getByTestId("daily-goal-mascot");
    await expect(mascotBadge).toHaveAttribute("data-mood", "hepi");
    await expect(dailyGoalSection.getByText("(0/30 Qs)")).toBeVisible();

    // Next day with 0 solved transitions mascot to Sadie (sad) via DB state
    progressMock.setState({
      first_login_date: formatLocalDate(-1),
      last_active_date: null,
      solved_today: 0,
      daily_goal: 30,
      daily_history: {},
    });
    await page.reload();
    await expect(mascotBadge).toHaveAttribute("data-mood", "sadie");

    // 2-3 days without solving transitions mascot to Angie (angry) via DB state
    progressMock.setState({
      first_login_date: formatLocalDate(-2),
      last_active_date: null,
      solved_today: 0,
      daily_goal: 30,
      daily_history: {},
    });
    await page.reload();
    await expect(mascotBadge).toHaveAttribute("data-mood", "angie");

    // Solving at least half (15/30 Qs) transitions mascot to Exie (excited) via DB state
    const todayKey = formatLocalDate(0);
    progressMock.setState({
      coins: 75,
      streak_days: 1,
      last_streak_date: todayKey,
      first_login_date: todayKey,
      last_active_date: todayKey,
      current_date: todayKey,
      solved_today: 15,
      daily_goal: 30,
      daily_history: { [todayKey]: 15 },
    });
    await page.reload();
    await expect(mascotBadge).toHaveAttribute("data-mood", "exie");
    await expect(dailyGoalSection.getByText("(15/30 Qs)")).toBeVisible();
    await expect(practicePage.getByTestId("practice-coins-badge")).toContainText("75");

    const storedProgressKeys = await page.evaluate(() => ({
      dailyGoal: window.localStorage.getItem("practice_daily_goal_state"),
      questionProgress: window.localStorage.getItem("rankup_question_progress_v1"),
    }));
    expect(storedProgressKeys.dailyGoal).toBeNull();
    expect(storedProgressKeys.questionProgress).toBeNull();
    const heroCarousel = practicePage.getByTestId("practice-hero-carousel");
    await expect(heroCarousel).toBeVisible();
    await expect(heroCarousel.locator('[data-testid^="hero-banner-slide-"]')).toHaveCount(8);
    await expect(heroCarousel.locator("button")).toHaveCount(0);
    await expect(heroCarousel).toHaveAttribute("data-active-index", "0");

    const carouselBox = await heroCarousel.boundingBox();
    expect(carouselBox).not.toBeNull();
    if (carouselBox) {
      const startX = carouselBox.x + carouselBox.width * 0.78;
      const midY = carouselBox.y + carouselBox.height * 0.5;
      await page.mouse.move(startX, midY);
      await page.mouse.down();
      await page.mouse.move(startX - 120, midY, { steps: 6 });
      await page.mouse.up();
      await expect(heroCarousel).toHaveAttribute("data-active-index", "1");

      await page.mouse.move(carouselBox.x + carouselBox.width * 0.22, midY);
      await page.mouse.down();
      await page.mouse.move(carouselBox.x + carouselBox.width * 0.22 + 120, midY, {
        steps: 6,
      });
      await page.mouse.up();
      await expect(heroCarousel).toHaveAttribute("data-active-index", "0");
    }
    await expect(practicePage.getByTestId("practice-bento-skeleton")).toBeVisible();
    const leftCountdownCard = practicePage.getByTestId("bento-card-left");
    await expect(leftCountdownCard).toBeVisible();
    await expect(leftCountdownCard).toContainText("BITSAT 2028");
    await expect(leftCountdownCard).toContainText("Days Left");
    await expect(practicePage.getByTestId("bento-card-right-top")).toContainText("BITSAT");
    const rightBottomCard = practicePage.getByTestId("bento-card-right-bottom");
    await expect(rightBottomCard).toBeVisible();
    await expect(rightBottomCard).toContainText("Courses");
    await expect
      .poll(async () =>
        rightBottomCard
          .locator("img")
          .evaluate(
            (img) =>
              (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0
          )
      )
      .toBe(true);
    await expect(practicePage.getByText("Points Earned Today")).toHaveCount(0);
    const pyqSection = practicePage.getByTestId("practice-pyq-skeleton");
    await expect(pyqSection).toBeVisible();
    await expect(pyqSection.locator("img")).toHaveCount(14);
    await expect(pyqSection.locator('[data-testid^="pyq-exam-card-"]').first()).toHaveAttribute(
      "data-testid",
      "pyq-exam-card-jee-main"
    );
    await expect(pyqSection.locator('[data-testid^="pyq-exam-card-"]').last()).toHaveAttribute(
      "data-testid",
      "pyq-exam-card-bitsat"
    );
    await expect(practicePage.getByTestId("practice-formula-skeleton")).toBeVisible();

    const mockTestBanner = practicePage.getByTestId("practice-mocktest-banner");
    await mockTestBanner.scrollIntoViewIfNeeded();
    await expect(mockTestBanner).toBeVisible();
    await expect(mockTestBanner).toContainText("Mock Tests");
    await expect(mockTestBanner.getByRole("button", { name: "View Mock Tests" })).toBeVisible();
    await expect(mockTestBanner).toHaveAttribute("data-popped", "true");
    await expect
      .poll(async () =>
        mockTestBanner
          .locator("img")
          .evaluate(
            (img) =>
              (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0
          )
      )
      .toBe(true);

    const floatingDock = practicePage.getByTestId("practice-floating-dock");
    await expect(floatingDock).toBeVisible();
    for (const tabLabel of ["Home", "Trick Bits", "Tests", "Notebooks"]) {
      await expect(floatingDock.getByRole("button", { name: tabLabel })).toBeVisible();
    }
    const rankieeLink = floatingDock.getByRole("link", { name: "Rankiee" });
    await expect(rankieeLink).toBeVisible();
    await expect(floatingDock.getByRole("button", { name: "Home" })).toHaveAttribute(
      "aria-current",
      "page"
    );

    // Native scroll on /practice (no Lenis class) reveals compact scrolled navbar
    const hasLenisOnPractice = await page.evaluate(() =>
      document.documentElement.classList.contains("lenis")
    );
    expect(hasLenisOnPractice).toBe(false);

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    const practiceScrolledNav = page.getByTestId("practice-scrolled-navbar");
    await expect(practiceScrolledNav).toHaveAttribute("aria-hidden", "true");
    await page.evaluate(() => window.scrollTo({ top: 140, behavior: "instant" }));
    await expect(practiceScrolledNav).toHaveAttribute("aria-hidden", "false");
    const scrolledGoalPill = practiceScrolledNav.getByTestId("scrolled-daily-goal-pill");
    await expect(scrolledGoalPill).toHaveAttribute("data-mood", "exie");
    await expect(scrolledGoalPill).toContainText("(15/30 Qs)");
    await expect(
      practiceScrolledNav.getByRole("button", { name: "Open profile menu" })
    ).toContainText("I");
    await expect(practiceScrolledNav.getByTestId("scrolled-streak-link")).toBeVisible();

    // Clicking the scrolled daily goal pill opens /practice/daily-goal
    await scrolledGoalPill.click();
    await expect(page).toHaveURL(/\/practice\/daily-goal$/);
    const dailyGoalPage = page.getByTestId("daily-goal-page");
    await expect(dailyGoalPage).toBeVisible();
    await expect(dailyGoalPage.getByTestId("daily-goal-progress-card")).toContainText("15 Qs");
    await expect(dailyGoalPage.getByTestId("daily-goal-streak-card")).toContainText(
      /days? streak/i
    );
    await expect(dailyGoalPage.getByTestId("daily-goal-calendar-card")).toContainText("Rank Up");
    await expect(dailyGoalPage.getByText("MARKS")).toHaveCount(0);

    await dailyGoalPage.getByTestId("edit-daily-goal-btn").click();
    const editGoalModal = page.getByTestId("edit-daily-goal-modal");
    await expect(editGoalModal).toBeVisible();
    await editGoalModal.getByTestId("goal-preset-45").click();
    await editGoalModal.getByTestId("save-daily-goal-btn").click();
    await expect(editGoalModal).toBeHidden();
    await expect(dailyGoalPage.getByTestId("daily-goal-progress-card")).toContainText("/ 45");

    await dailyGoalPage.getByRole("link", { name: "Back to practice" }).click();
    await expect(page).toHaveURL(/\/practice$/);
    await page.evaluate(() => window.scrollTo({ top: 140, behavior: "instant" }));
    await expect(practiceScrolledNav).toHaveAttribute("aria-hidden", "false");

    // Clicking the left profile button opens the slide-out profile menu drawer
    await page
      .getByTestId("practice-scrolled-navbar")
      .getByRole("button", { name: "Open profile menu" })
      .click();
    const profileDrawer = page.getByTestId("practice-profile-drawer");
    await expect(profileDrawer).toHaveAttribute("aria-hidden", "false");
    await expect(profileDrawer.getByText("Ibrahim")).toBeVisible();

    // Close drawer, click left countdown card, add TS EAMCET on /practice/exams
    await page.keyboard.press("Escape");
    await expect(profileDrawer).toHaveAttribute("aria-hidden", "true");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await leftCountdownCard.click();
    await expect(page).toHaveURL(/\/practice\/exams$/);

    const myExamsPage = page.getByTestId("my-exams-page");
    await expect(myExamsPage).toBeVisible();
    await expect(myExamsPage.getByTestId("targeted-exam-card-bitsat")).toBeVisible();
    await myExamsPage
      .getByTestId("other-exam-card-ts-eamcet")
      .getByRole("button", { name: /Add/i })
      .click();
    await expect(myExamsPage.getByTestId("targeted-exam-card-ts-eamcet")).toBeVisible();

    // Clicking Update opens Select Your Exam Date bottom sheet modal
    await myExamsPage
      .getByTestId("targeted-exam-card-jee-main")
      .getByRole("button", { name: "Update" })
      .click();
    const dateModal = page.getByTestId("exam-date-modal");
    await expect(dateModal).toBeVisible();
    await expect(dateModal.getByText("Select Your Exam Date")).toBeVisible();
    await dateModal.getByTestId("exam-date-option-2028-01-24").click();
    await dateModal.getByTestId("confirm-update-exam-date-btn").click();
    await expect(dateModal).toBeHidden();
    await expect(myExamsPage.getByTestId("targeted-exam-card-jee-main")).toContainText("24 Jan");

    // Navigate back to /practice and open Rankiee page from floating dock
    await myExamsPage.getByRole("link", { name: "Back to practice" }).click();
    await expect(page).toHaveURL(/\/practice$/);
    await page.getByTestId("practice-floating-dock").getByRole("link", { name: "Rankiee" }).click();
    await expect(page).toHaveURL(/\/practice\/rankiee$/);
    const rankieePage = page.getByTestId("rankiee-page");
    await expect(rankieePage).toBeVisible();
    await expect(rankieePage.getByRole("heading", { name: "Rankiee" })).toBeVisible();
    await expect(rankieePage.getByTestId("rankiee-skeleton")).toHaveCount(0);
    await expect(
      rankieePage.getByRole("button", { name: "Capture photo", exact: true })
    ).toBeVisible();
    await rankieePage.getByRole("button", { name: "Open prompt input" }).click();
    await expect(
      rankieePage.getByRole("button", { name: "Capture photo with camera" })
    ).toBeVisible();
    await expect(rankieePage.getByText("GPT 5.5")).toHaveCount(0);
    await expect(rankieePage.getByText("Medium")).toHaveCount(0);
    await rankieePage.getByRole("textbox", { name: "Prompt" }).fill("Rotational motion tip");
    await rankieePage.getByRole("button", { name: "Send prompt" }).click();
    await expect(rankieePage.getByTestId("rankiee-messages")).toContainText(
      "Rotational motion tip"
    );

    // Navigate back to /practice and open Learning (/practice/learn) via Courses bento card
    await rankieePage.getByRole("link", { name: "Back to practice" }).click();
    await expect(page).toHaveURL(/\/practice$/);

    const savedVideoDb: Record<
      string,
      {
        item_id: string;
        item_type: "video" | "playlist";
        title: string;
        channel_title: string;
        thumbnail_url: string;
        duration_label: string;
        video_count: number;
        completed_video_ids: string[];
        last_video_id: string | null;
        last_video_title: string | null;
        watched_seconds: number;
        progress_percent: number;
        is_saved: boolean;
        updated_at: string;
      }
    > = {};

    await page.route("**/api/videos/**", async (route) => {
      const reqUrl = new URL(route.request().url());
      const path = reqUrl.pathname;

      if (path === "/api/videos/search") {
        const q = (reqUrl.searchParams.get("q") || "").toLowerCase();
        if (q.includes("18+") || q.includes("movie")) {
          await route.fulfill({
            status: 400,
            contentType: "application/json",
            body: JSON.stringify({
              detail: "Only study and exam preparation searches are allowed.",
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            query: q,
            items: [
              {
                item_id: "StwUNDxdw2c",
                item_type: "video",
                title: "Electrostatics in 1 Shot - JEE Main Physics",
                channel_title: "Physics Wallah",
                thumbnail_url: "",
                duration_label: "3h 47m",
                video_count: 1,
              },
              {
                item_id: "PLxpvILv_x_yArI9aop9n9780b-uJCqpYj",
                item_type: "playlist",
                title: "Electrostatics Complete JEE Playlist",
                channel_title: "Motion NV Sir",
                thumbnail_url: "",
                duration_label: "2 videos",
                video_count: 2,
              },
            ],
          }),
        });
        return;
      }

      if (path === "/api/videos/playlist") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            playlist_id: "PLxpvILv_x_yArI9aop9n9780b-uJCqpYj",
            title: "Electrostatics Complete JEE Playlist",
            channel_title: "Motion NV Sir",
            thumbnail_url: "",
            video_count: 2,
            lessons: [
              {
                video_id: "2olygp68xmY",
                title: "Electrostatics Lecture 01",
                thumbnail_url: "",
                duration_label: "42:10",
                position: 1,
              },
              {
                video_id: "BBSzELxYgcw",
                title: "Electrostatics Lecture 02",
                thumbnail_url: "",
                duration_label: "38:05",
                position: 2,
              },
            ],
          }),
        });
        return;
      }

      if (path === "/api/videos/saved") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ items: Object.values(savedVideoDb) }),
        });
        return;
      }

      if (path === "/api/videos/save") {
        const body = route.request().postDataJSON() as {
          item_id: string;
          item_type: "video" | "playlist";
          title: string;
          channel_title: string;
          thumbnail_url: string;
          duration_label: string;
          video_count: number;
          is_saved: boolean;
        };
        const prev = savedVideoDb[body.item_id];
        savedVideoDb[body.item_id] = {
          ...(prev ?? {
            completed_video_ids: [],
            last_video_id: null,
            last_video_title: null,
            watched_seconds: 0,
            progress_percent: 0,
          }),
          item_id: body.item_id,
          item_type: body.item_type,
          title: body.title,
          channel_title: body.channel_title,
          thumbnail_url: body.thumbnail_url,
          duration_label: body.duration_label,
          video_count: body.video_count,
          is_saved: body.is_saved,
          updated_at: new Date().toISOString(),
        };
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ item: savedVideoDb[body.item_id] }),
        });
        return;
      }

      if (path === "/api/videos/track") {
        const body = route.request().postDataJSON() as {
          item_id: string;
          item_type: "video" | "playlist";
          title: string;
          channel_title: string;
          thumbnail_url: string;
          duration_label: string;
          video_count: number;
          last_video_id?: string;
          last_video_title?: string;
          toggle_completed_video_id?: string;
          mark_completed?: boolean;
        };
        const prev = savedVideoDb[body.item_id] ?? {
          item_id: body.item_id,
          item_type: body.item_type,
          title: body.title,
          channel_title: body.channel_title,
          thumbnail_url: body.thumbnail_url,
          duration_label: body.duration_label,
          video_count: body.video_count,
          completed_video_ids: [] as string[],
          last_video_id: null,
          last_video_title: null,
          watched_seconds: 0,
          progress_percent: 0,
          is_saved: false,
          updated_at: new Date().toISOString(),
        };
        let completed = [...prev.completed_video_ids];
        if (body.toggle_completed_video_id) {
          completed = completed.includes(body.toggle_completed_video_id)
            ? completed.filter((id) => id !== body.toggle_completed_video_id)
            : [...completed, body.toggle_completed_video_id];
        } else if (body.mark_completed === true && body.last_video_id) {
          if (!completed.includes(body.last_video_id)) completed.push(body.last_video_id);
        }
        const pct =
          body.item_type === "video"
            ? body.mark_completed
              ? 100
              : prev.progress_percent
            : Math.min(100, Math.round((completed.length / Math.max(1, body.video_count)) * 100));

        savedVideoDb[body.item_id] = {
          ...prev,
          completed_video_ids: completed,
          last_video_id: body.last_video_id ?? prev.last_video_id,
          last_video_title: body.last_video_title ?? prev.last_video_title,
          progress_percent: pct,
          updated_at: new Date().toISOString(),
        };
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ item: savedVideoDb[body.item_id] }),
        });
        return;
      }

      await route.fulfill({ status: 404, body: "{}" });
    });

    await practicePage.getByTestId("bento-card-right-bottom").click();
    await expect(page).toHaveURL(/\/practice\/learn$/);
    const learnPage = page.getByTestId("learn-page");
    await expect(learnPage).toBeVisible();
    await expect(learnPage.getByTestId("learn-search-input")).toHaveValue("");
    await expect(learnPage.getByTestId("learn-curated-group-physics")).toBeVisible();
    await expect(learnPage.getByTestId("learn-curated-group-chemistry")).toBeVisible();
    await expect(learnPage.getByTestId("learn-curated-group-maths")).toBeVisible();
    await learnPage.getByTestId("learn-subject-maths").click();
    await expect(learnPage.getByTestId("learn-curated-group-physics")).toHaveCount(0);
    await expect(learnPage.getByTestId("learn-curated-group-maths")).toBeVisible();
    await learnPage.getByTestId("learn-subject-all").click();
    await expect(learnPage.getByTestId("learn-curated-group-physics")).toBeVisible();

    // Blocked non-study search is rejected cleanly
    await learnPage.getByTestId("learn-search-input").fill("18+ movie");
    await learnPage.getByTestId("learn-search-submit").click();
    await expect(learnPage.getByTestId("learn-error-banner")).toContainText(/study/i);

    // Search study topic returns One Shot video and Playlist + exact tab order All, Oneshots, Playlists, Saved
    await learnPage.getByTestId("learn-search-input").fill("Electrostatics");
    await learnPage.getByTestId("learn-search-submit").click();
    await expect(learnPage.getByTestId("learn-card-StwUNDxdw2c")).toBeVisible();
    await expect(
      learnPage.getByTestId("learn-card-PLxpvILv_x_yArI9aop9n9780b-uJCqpYj")
    ).toBeVisible();
    await expect(learnPage.getByTestId("learn-tab-all")).toHaveText("All");
    await expect(learnPage.getByTestId("learn-tab-oneshot")).toHaveText("Oneshots");
    await expect(learnPage.getByTestId("learn-tab-playlist")).toHaveText("Playlists");
    await expect(learnPage.getByTestId("learn-tab-saved")).toHaveText("Saved");
    await learnPage.getByTestId("learn-tab-oneshot").click();
    await expect(learnPage.getByTestId("learn-card-StwUNDxdw2c")).toBeVisible();
    await expect(
      learnPage.getByTestId("learn-card-PLxpvILv_x_yArI9aop9n9780b-uJCqpYj")
    ).toHaveCount(0);
    await learnPage.getByTestId("learn-tab-all").click();

    // Play One Shot embedded right inside the website, save, and mark complete
    await learnPage
      .getByTestId("learn-card-StwUNDxdw2c")
      .getByRole("button", { name: /Electrostatics in 1 Shot/i })
      .click();
    const playerSection = learnPage.getByTestId("learn-player-section");
    await expect(playerSection).toBeVisible();
    await expect(
      playerSection.locator('iframe[src*="youtube.com/embed/StwUNDxdw2c"]')
    ).toBeVisible();
    await playerSection.getByTestId("learn-player-save-btn").click();
    await expect(learnPage.getByTestId("learn-saved-header-btn")).toContainText("Saved (1)");
    await playerSection.getByTestId("learn-player-complete-btn").click();
    await expect(playerSection.getByTestId("learn-player-progress-label")).toContainText(
      "100% watched"
    );

    // Open Playlist -> shows lecture list inside site & tracks per-lecture completion (1/2 -> 50%)
    await learnPage
      .getByTestId("learn-card-PLxpvILv_x_yArI9aop9n9780b-uJCqpYj")
      .getByRole("button", { name: /Electrostatics Complete JEE Playlist/i })
      .click();
    await expect(playerSection.getByTestId("learn-playlist-lessons")).toBeVisible();
    await expect(
      playerSection.locator('iframe[src*="youtube.com/embed/2olygp68xmY"]')
    ).toBeVisible();
    await playerSection.getByRole("button", { name: "Mark lecture 1 complete" }).click();
    await expect(playerSection.getByTestId("learn-player-progress-label")).toContainText(
      "50% watched"
    );

    // Saved tab retains the saved study item
    await learnPage.getByTestId("learn-tab-saved").click();
    await expect(learnPage.getByTestId("learn-card-StwUNDxdw2c")).toBeVisible();
  });

  test("returning onboarded Google user redirects straight to dashboard and logout clears session", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const progressMock = await setupMockProgressDb(page);

    let loggedIn = false;
    let logoutCalled = false;

    await page.route("**/api/auth/google/login", async (route) => {
      loggedIn = true;
      await route.fulfill({
        status: 302,
        headers: { Location: "/login?auth=google" },
      });
    });

    await page.route("**/api/auth/me", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(
          loggedIn
            ? {
                authenticated: true,
                user: {
                  id: "user-123",
                  email: "returning@example.com",
                  name: "Adithya",
                  phone: "919392640702",
                  phone_verified: true,
                  stream: "engineering",
                  class_level: "Class 12",
                  exam_year: "2027",
                  exams: ["jee-main", "bitsat"],
                  onboarding_completed: true,
                },
              }
            : { authenticated: false, user: null }
        ),
      });
    });

    await page.route("**/api/auth/logout", async (route) => {
      loggedIn = false;
      logoutCalled = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ loggedOut: true }),
      });
    });

    await page.goto("/login");
    await expect(page.getByTestId("google-exam-orbit")).toBeVisible();
    await page.getByTestId("continue-google-btn").click();

    await expect(page).toHaveURL(/\/practice$/);
    const practicePage = page.getByTestId("practice-page");
    await expect(practicePage).toBeVisible();
    const highFiveModal = page.getByTestId("login-high-five-modal");
    await expect(highFiveModal).toBeVisible();
    await expect(highFiveModal.locator('img[src="/animations/team-high-five.webp"]')).toBeVisible();
    await highFiveModal.getByRole("button", { name: "Let's Go" }).click();
    await expect(highFiveModal).toBeHidden();
    await expect(practicePage.getByRole("heading", { name: /Hey, Adithya/i })).toBeVisible();

    await practicePage.getByTestId("bento-card-right-top").click();
    await expect(page).toHaveURL(/\/practice\/exam$/);
    const examOverviewPage = page.getByTestId("exam-fresh-page");
    await expect(examOverviewPage).toBeVisible();
    await expect(
      examOverviewPage.getByRole("heading", { name: "JEE Main", exact: true })
    ).toBeVisible();
    await expect(examOverviewPage.getByText("Your Progress")).toBeVisible();
    await expect(examOverviewPage.getByTestId("archery-progress-board")).toBeVisible();
    await expect(examOverviewPage.getByText(/Weightage & Chapter Analysis/i)).toHaveCount(0);
    await expect(examOverviewPage.getByText(/Personalized Practice Test Series/i)).toHaveCount(0);
    await expect(examOverviewPage.getByText("Quizrr")).toHaveCount(0);
    await expect(examOverviewPage.getByText("MARKS")).toHaveCount(0);
    await examOverviewPage
      .getByRole("navigation", { name: "Exam navigation" })
      .getByRole("button", { name: "Phy", exact: true })
      .click();
    await expect(examOverviewPage.getByText(/Showing chapters/i)).toBeVisible();
    await examOverviewPage
      .getByRole("button", { name: /Electrostatics/i })
      .first()
      .click();

    const chapterDetail = page.getByTestId("chapter-detail-view");
    await expect(chapterDetail).toBeVisible();
    await expect(chapterDetail.getByRole("heading", { name: "Electrostatics" })).toBeVisible();
    await expect(chapterDetail.getByTestId("chapter-pyq-trends")).toBeVisible();

    await chapterDetail.getByTestId("open-all-pyqs-btn").click();
    const questionsView = page.getByTestId("chapter-questions-view");
    await expect(questionsView).toBeVisible();
    await expect(questionsView.getByText(/All Questions/i)).toBeVisible();

    await questionsView.getByRole("button", { name: "Practice Chapter" }).click();
    const solverView = page.getByTestId("question-solver-view");
    await expect(solverView).toBeVisible();
    await expect(solverView.getByTestId("solver-timer-pill")).toBeVisible();
    await expect(solverView.getByTestId("check-answer-btn")).toBeDisabled();

    const sortedQs = progressMock.getSortedQuestions();
    const submitAnswer = async (idx: number, wrong = false) => {
      const qItem = sortedQs[idx] ?? { question_type: "MCQ", correct_option: "B" };
      const answer = wrong
        ? qItem.question_type.toUpperCase() === "NUMERICAL"
          ? "999999"
          : qItem.correct_option.toUpperCase() === "A"
            ? "B"
            : "A"
        : qItem.correct_option;

      if (qItem.question_type.toUpperCase() === "NUMERICAL") {
        await solverView.getByPlaceholder(/Type your numerical answer/i).fill(answer);
      } else {
        await solverView.getByTestId(`solver-option-${answer.toUpperCase()}`).click();
      }
      await solverView.getByTestId("check-answer-btn").click();
    };

    // Wrong option -> plays sadie-wrong-answer.webp at corner, navbar stays normal
    const topNavBar = solverView.getByTestId("solver-top-navbar");
    await expect(topNavBar).toHaveAttribute("data-fire-active", "false");
    await submitAnswer(0, true);
    const wrongPeek = solverView.getByTestId("answer-reaction-peek");
    await expect(wrongPeek).toBeVisible();
    await expect(wrongPeek).toHaveAttribute("data-reaction", "wrong");
    await expect(wrongPeek.locator('img[src="/animations/sadie-wrong-answer.webp"]')).toBeVisible();
    await expect(solverView.getByTestId("show-correct-answer-btn")).toBeVisible();
    await expect(solverView.getByTestId("try-again-btn")).toBeVisible();
    await expect(page.getByTestId("streak-celebration-modal")).toHaveCount(0);
    await expect(topNavBar).toHaveAttribute("data-fire-active", "false");

    // Retry Q1 right -> streak = 1 (navbar still normal), Exie FIRST then hepi-streak.webp
    await solverView.getByTestId("try-again-btn").click();
    await submitAnswer(0);
    await expect(topNavBar).toHaveAttribute("data-fire-active", "false");
    const correctPeek = solverView.getByTestId("answer-reaction-peek");
    await expect(correctPeek).toBeVisible();
    await expect(correctPeek).toHaveAttribute("data-reaction", "correct");
    await expect(
      correctPeek.locator('img[src="/animations/exie-correct-answer.webp"]')
    ).toBeVisible();
    await expect(page.getByTestId("streak-celebration-modal")).toHaveCount(0);

    const streakModal = page.getByTestId("streak-celebration-modal");
    await expect(streakModal).toBeVisible({ timeout: 5000 });
    await expect(solverView.getByTestId("answer-reaction-peek")).toHaveCount(0);
    await expect(streakModal.locator('img[src="/animations/hepi-streak.webp"]')).toBeVisible();
    await expect(streakModal).toContainText("1-Day Streak!");
    await streakModal.getByRole("button", { name: "Keep Going" }).click();
    await expect(streakModal).toBeHidden();

    // Q2 right (consecutive = 2) -> top navbar activates fire progress bar ("2 Correct")
    await solverView.getByRole("button", { name: "Next" }).click();
    await submitAnswer(1);
    await expect(topNavBar).toHaveAttribute("data-fire-active", "true");
    await expect(solverView.getByTestId("solver-fire-streak-label")).toContainText("2 Correct");
    await expect(solverView.getByTestId("solver-fire-progressbar")).toBeVisible();
    await expect(solverView.getByTestId("answer-reaction-peek")).toBeVisible();

    // Q3 right (consecutive = 3) -> "3 Correct" fire bar + Exie corner THEN fullscreen Angie On Fire
    await solverView.getByRole("button", { name: "Next" }).click();
    await submitAnswer(2);
    await expect(solverView.getByTestId("solver-fire-streak-label")).toContainText("3 Correct");
    const angieOverlay = page.getByTestId("combo-milestone-overlay");
    await expect(angieOverlay).toBeVisible({ timeout: 5000 });
    await expect(angieOverlay).toHaveAttribute("data-combo", "angie-on-fire");
    await expect(angieOverlay.locator('img[src="/animations/angie-on-fire.webp"]')).toBeVisible();
    await expect(angieOverlay).toBeHidden({ timeout: 5000 });

    // Q4 right (consecutive = 4) -> "4 Correct"
    await solverView.getByRole("button", { name: "Next" }).click();
    await submitAnswer(3);
    await expect(solverView.getByTestId("solver-fire-streak-label")).toContainText("4 Correct");

    // Q5 right (consecutive = 5) -> "5 Correct" + Exie corner THEN fullscreen Sadie Blown Kiss
    await solverView.getByRole("button", { name: "Next" }).click();
    await submitAnswer(4);
    await expect(solverView.getByTestId("solver-fire-streak-label")).toContainText("5 Correct");
    const sadieOverlay = page.getByTestId("combo-milestone-overlay");
    await expect(sadieOverlay).toBeVisible({ timeout: 5000 });
    await expect(sadieOverlay).toHaveAttribute("data-combo", "sadie-blown-kiss");
    await expect(
      sadieOverlay.locator('img[src="/animations/sadie-blown-kiss.webp"]')
    ).toBeVisible();
    await expect(sadieOverlay).toBeHidden({ timeout: 5000 });

    // Q6..Q9 right
    for (let idx = 5; idx <= 8; idx += 1) {
      await solverView.getByRole("button", { name: "Next" }).click();
      await submitAnswer(idx);
      await expect(solverView.getByTestId("solver-fire-streak-label")).toContainText(
        `${idx + 1} Correct`
      );
    }

    // Q10 right (consecutive = 10) -> "10 Correct" fire bar + hepi-lift-off.webp + bold YOU'RE ROCKING!
    await solverView.getByRole("button", { name: "Next" }).click();
    await submitAnswer(9);
    await expect(solverView.getByTestId("solver-fire-streak-label")).toContainText("10 Correct");
    const liftOffOverlay = page.getByTestId("combo-milestone-overlay");
    await expect(liftOffOverlay).toBeVisible({ timeout: 5000 });
    await expect(liftOffOverlay).toHaveAttribute("data-combo", "hepi-lift-off");
    await expect(liftOffOverlay.locator('img[src="/animations/hepi-lift-off.webp"]')).toBeVisible();
    await expect(liftOffOverlay.getByTestId("rocking-milestone-text")).toContainText(
      /YOU'RE ROCKING!/i
    );
    await expect(liftOffOverlay).toBeHidden({ timeout: 5000 });

    // Wrong Q11 resets streak and returns navbar back to normal
    await solverView.getByRole("button", { name: "Next" }).click();
    await submitAnswer(10, true);
    await expect(topNavBar).toHaveAttribute("data-fire-active", "false");
    await expect(solverView.getByTestId("solver-fire-progressbar")).toHaveCount(0);

    await solverView.getByRole("button", { name: "Back to question list" }).click();

    await questionsView.getByRole("button", { name: "Topic-Wise PYQs" }).click();
    await expect(questionsView.getByTestId("topic-wise-panel")).toBeVisible();

    await questionsView.getByRole("button", { name: "Back to chapter overview" }).click();
    await chapterDetail.getByRole("button", { name: "Back to chapters" }).click();
    await examOverviewPage.getByRole("link", { name: "Back to practice" }).click();
    await expect(page).toHaveURL(/\/practice$/);
    await expect(practicePage.getByTestId("daily-goal-section")).toContainText("(10/30 Qs)");
    await expect(practicePage.getByTestId("daily-goal-mascot")).toHaveAttribute(
      "data-mood",
      "hepi"
    );
    await expect(practicePage.getByTestId("practice-coins-badge")).toContainText("50");
    await expect(practicePage.getByTestId("scrolled-streak-link")).toContainText("1");

    // Full reload proves coins, streak, and solved count persist in DB without localStorage
    await page.reload();
    await expect(practicePage.getByTestId("daily-goal-section")).toContainText("(10/30 Qs)");
    await expect(practicePage.getByTestId("practice-coins-badge")).toContainText("50");
    await expect(practicePage.getByTestId("scrolled-streak-link")).toContainText("1");
    const noLocalProgress = await page.evaluate(() => ({
      dailyGoal: window.localStorage.getItem("practice_daily_goal_state"),
      questionProgress: window.localStorage.getItem("rankup_question_progress_v1"),
    }));
    expect(noLocalProgress.dailyGoal).toBeNull();
    expect(noLocalProgress.questionProgress).toBeNull();

    // Clicking coins pill opens /practice/coins with hepi-coins.webp, coin total, and isometric levels path
    await practicePage.getByTestId("practice-coins-badge").click();
    await expect(page).toHaveURL(/\/practice\/coins$/);
    const coinsPage = page.getByTestId("coins-page");
    await expect(coinsPage).toBeVisible();
    await expect(coinsPage.locator('img[src="/animations/hepi-coins.webp"]')).toBeVisible();
    await expect(coinsPage.getByTestId("coins-balance-card")).toContainText("50");
    await expect(coinsPage.getByTestId("coins-levels-path")).toBeVisible();
    await expect(coinsPage.getByTestId("coins-level-10")).toHaveAttribute(
      "data-state",
      "completed"
    );
    await expect(coinsPage.getByTestId("coins-level-11")).toHaveAttribute("data-state", "active");
    await coinsPage.getByRole("link", { name: "Back to practice" }).click();
    await expect(page).toHaveURL(/\/practice$/);

    await practicePage.getByTestId("practice-menu-trigger").click();
    const drawer = page.getByTestId("practice-profile-drawer");
    await expect(drawer).toHaveAttribute("aria-hidden", "false");
    await drawer.getByRole("button", { name: "Logout" }).click();

    await expect(page).toHaveURL(/\/login$/);
    expect(logoutCalled).toBe(true);
    await expect(page.getByTestId("google-exam-orbit")).toBeVisible();
    const storedProfile = await page.evaluate(() =>
      window.localStorage.getItem("practice_student_profile")
    );
    expect(storedProfile).toBeNull();
  });
});
