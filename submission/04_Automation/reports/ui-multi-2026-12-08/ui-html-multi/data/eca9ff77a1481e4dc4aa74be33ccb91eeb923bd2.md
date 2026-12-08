# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: ux.spec.ts >> UI-UX-10 [DEF-019] mobile: the navigation menu opens and exposes Sign out
- Location: ui\specs\ux.spec.ts:101:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator:  getByTitle('Sign out of FinPilot')
Expected: visible
Received: hidden
Timeout:  15000ms

Call log:
  - Expect "toBeVisible" getByTitle('Sign out of FinPilot') with timeout 15000ms
  - waiting for getByTitle('Sign out of FinPilot')
    33 × locator resolved to <button type="button" title="Sign out of FinPilot" class="signout inline-flex items-center gap-1.5">…</button>
       - unexpected value "hidden"

```

```yaml
- banner:
  - link "FinPilot":
    - /url: /customers
  - button "Toggle navigation menu":
    - img
- main:
  - heading "Customers" [level=1]
  - paragraph: 120 customers in total
  - search "Filter customers":
    - text: Search
    - searchbox "Search"
    - text: Segment
    - combobox "Segment":
      - option "All segments" [selected]
      - option "Mass"
      - option "Affluent"
      - option "HNI"
    - text: KYC status
    - combobox "KYC status":
      - option "All statuses" [selected]
      - option "Verified"
      - option "Pending"
      - option "In review"
    - text: Sort by
    - combobox "Sort by":
      - option "Name, A to Z" [selected]
      - option "Name, Z to A"
      - option "Highest portfolio value"
      - option "Lowest portfolio value"
      - option "Newest customers"
      - option "Customer ID"
  - table "Customers, page 1 of 6":
    - caption: Customers, page 1 of 6
    - rowgroup:
      - row "Customer City Segment KYC Risk level Accounts Portfolio value":
        - columnheader "Customer"
        - columnheader "City"
        - columnheader "Segment"
        - columnheader "KYC"
        - columnheader "Risk level"
        - columnheader "Accounts"
        - columnheader "Portfolio value"
    - rowgroup:
      - link "View details for Aarav Bose":
        - cell "Aarav Bose C0089 aarav.bose89@example.test":
          - link "Aarav Bose":
            - /url: /customers/C0089
          - text: C0089 aarav.bose89@example.test
        - cell "Jaipur, RJ"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Aggressive"
        - cell "2"
        - cell "₹5.92 L"
      - link "View details for Aarav Rao":
        - cell "Aarav Rao C0010 aarav.rao10@example.test":
          - link "Aarav Rao":
            - /url: /customers/C0010
          - text: C0010 aarav.rao10@example.test
        - cell "Ahmedabad, GJ"
        - cell "Mass"
        - cell "KYC in review"
        - cell "Conservative"
        - cell "1"
        - cell "₹4.54 L"
      - link "View details for Aditi Iyer":
        - cell "Aditi Iyer C0047 aditi.iyer47@example.test":
          - link "Aditi Iyer":
            - /url: /customers/C0047
          - text: C0047 aditi.iyer47@example.test
        - cell "Mumbai, MH"
        - cell "Mass"
        - cell "KYC in review"
        - cell "Aggressive"
        - cell "1"
        - cell "No holdings"
      - link "View details for Aditi Iyer":
        - cell "Aditi Iyer C0067 aditi.iyer67@example.test":
          - link "Aditi Iyer":
            - /url: /customers/C0067
          - text: C0067 aditi.iyer67@example.test
        - cell "Chennai, TN"
        - cell "Affluent"
        - cell "KYC verified"
        - cell "Conservative"
        - cell "1"
        - cell "₹2.37 L"
      - link "View details for Aditi Kapoor":
        - cell "Aditi Kapoor C0009 aditi.kapoor9@example.test":
          - link "Aditi Kapoor":
            - /url: /customers/C0009
          - text: C0009 aditi.kapoor9@example.test
        - cell "Chennai, TN"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Moderate"
        - cell "1"
        - cell "No holdings"
      - link "View details for Aditi Malhotra":
        - cell "Aditi Malhotra C0014 aditi.malhotra14@example.test":
          - link "Aditi Malhotra":
            - /url: /customers/C0014
          - text: C0014 aditi.malhotra14@example.test
        - cell "Jaipur, RJ"
        - cell "Affluent"
        - cell "KYC verified"
        - cell "Moderate"
        - cell "2"
        - cell "₹2.90 L"
      - link "View details for Aditi Nair":
        - cell "Aditi Nair C0033 aditi.nair33@example.test":
          - link "Aditi Nair":
            - /url: /customers/C0033
          - text: C0033 aditi.nair33@example.test
        - cell "Pune, MH"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Growth"
        - cell "1"
        - cell "₹2.09 L"
      - link "View details for Aditi Reddy":
        - cell "Aditi Reddy C0018 aditi.reddy18@example.test":
          - link "Aditi Reddy":
            - /url: /customers/C0018
          - text: C0018 aditi.reddy18@example.test
        - cell "Delhi, DL"
        - cell "Affluent"
        - cell "KYC verified"
        - cell "Aggressive"
        - cell "1"
        - cell "₹72,919"
      - link "View details for Aditi Sharma":
        - cell "Aditi Sharma C0108 aditi.sharma108@example.test":
          - link "Aditi Sharma":
            - /url: /customers/C0108
          - text: C0108 aditi.sharma108@example.test
        - cell "Pune, MH"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Aggressive"
        - cell "1"
        - cell "₹2.50 L"
      - link "View details for Aditi Verma":
        - cell "Aditi Verma C0043 aditi.verma43@example.test":
          - link "Aditi Verma":
            - /url: /customers/C0043
          - text: C0043 aditi.verma43@example.test
        - cell "Mumbai, MH"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Growth"
        - cell "2"
        - cell "₹2.87 L"
      - link "View details for Aditya Bose":
        - cell "Aditya Bose C0048 aditya.bose48@example.test":
          - link "Aditya Bose":
            - /url: /customers/C0048
          - text: C0048 aditya.bose48@example.test
        - cell "Bengaluru, KA"
        - cell "Affluent"
        - cell "KYC verified"
        - cell "Conservative"
        - cell "2"
        - cell "₹6.89 L"
      - link "View details for Aditya Bose":
        - cell "Aditya Bose C0056 aditya.bose56@example.test":
          - link "Aditya Bose":
            - /url: /customers/C0056
          - text: C0056 aditya.bose56@example.test
        - cell "Jaipur, RJ"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Growth"
        - cell "1"
        - cell "₹2.92 L"
      - link "View details for Aditya Bose":
        - cell "Aditya Bose C0117 aditya.bose117@example.test":
          - link "Aditya Bose":
            - /url: /customers/C0117
          - text: C0117 aditya.bose117@example.test
        - cell "Chennai, TN"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Conservative"
        - cell "1"
        - cell "₹3.75 L"
      - link "View details for Aditya Jain":
        - cell "Aditya Jain C0061 aditya.jain61@example.test":
          - link "Aditya Jain":
            - /url: /customers/C0061
          - text: C0061 aditya.jain61@example.test
        - cell "Chennai, TN"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Moderate"
        - cell "1"
        - cell "₹68,446"
      - link "View details for Aditya Kulkarni":
        - cell "Aditya Kulkarni C0036 aditya.kulkarni36@example.test":
          - link "Aditya Kulkarni":
            - /url: /customers/C0036
          - text: C0036 aditya.kulkarni36@example.test
        - cell "Jaipur, RJ"
        - cell "Mass"
        - cell "KYC in review"
        - cell "Growth"
        - cell "2"
        - cell "₹7.45 L"
      - link "View details for Aditya Menon":
        - cell "Aditya Menon C0024 aditya.menon24@example.test":
          - link "Aditya Menon":
            - /url: /customers/C0024
          - text: C0024 aditya.menon24@example.test
        - cell "Bengaluru, KA"
        - cell "Mass"
        - cell "KYC pending"
        - cell "Aggressive"
        - cell "1"
        - cell "₹4.14 L"
      - link "View details for Aditya Sharma":
        - cell "Aditya Sharma C0060 aditya.sharma60@example.test":
          - link "Aditya Sharma":
            - /url: /customers/C0060
          - text: C0060 aditya.sharma60@example.test
        - cell "Kochi, KL"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Moderate"
        - cell "1"
        - cell "₹2.94 L"
      - link "View details for Ananya Jain":
        - cell "Ananya Jain C0097 ananya.jain97@example.test":
          - link "Ananya Jain":
            - /url: /customers/C0097
          - text: C0097 ananya.jain97@example.test
        - cell "Chennai, TN"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Aggressive"
        - cell "1"
        - cell "₹1.45 L"
      - link "View details for Ananya Malhotra":
        - cell "Ananya Malhotra C0045 ananya.malhotra45@example.test":
          - link "Ananya Malhotra":
            - /url: /customers/C0045
          - text: C0045 ananya.malhotra45@example.test
        - cell "Jaipur, RJ"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Moderate"
        - cell "1"
        - cell "₹1.41 L"
      - link "View details for Ananya Malhotra":
        - cell "Ananya Malhotra C0100 ananya.malhotra100@example.test":
          - link "Ananya Malhotra":
            - /url: /customers/C0100
          - text: C0100 ananya.malhotra100@example.test
        - cell "Pune, MH"
        - cell "Mass"
        - cell "KYC verified"
        - cell "Conservative"
        - cell "3"
        - cell "₹18.54 L"
  - navigation "Pagination":
    - text: Showing 1–20 of 120
    - button "Previous page" [disabled]:
      - img
    - button "Page 1": "1"
    - button "Page 2": "2"
    - button "Page 6": "6"
    - button "Next page":
      - img
    - text: Rows per page
    - combobox "Rows per page":
      - option "20" [selected]
      - option "50"
      - option "100"
- region "Notifications alt+T"
- alert
```

# Test source

```ts
  7   | import { call, login } from '../../lib/http.ts';
  8   | import { logStep } from '../../lib/log.ts';
  9   | 
  10  | // Seed data (db/seed/data/customers.csv): C0002 Kabir Singh, C0020 Vivaan Gupta.
  11  | const KABIR = 'Kabir Singh';
  12  | const VIVAAN = 'Vivaan Gupta';
  13  | 
  14  | test('UI-UX-01 keyboard-only sign-in: Tab reaches Email then Password, Enter submits', { tag: '@xb' }, async ({ loginPage, page }) => {
  15  |   await loginPage.open();
  16  |   await expect(loginPage.email).toBeVisible();
  17  |   // Tab from the top of the document until the email field has focus (bounded, no fixed sleeps).
  18  |   let reached = false;
  19  |   for (let i = 0; i < 15 && !reached; i++) {
  20  |     await page.keyboard.press('Tab');
  21  |     reached = await loginPage.email.evaluate((el) => el === document.activeElement);
  22  |   }
  23  |   expect(reached, 'Email field must be reachable with Tab').toBe(true);
  24  |   await page.keyboard.type(USERS.viewer.email);
  25  |   await page.keyboard.press('Tab');
  26  |   await expect(loginPage.password).toBeFocused();
  27  |   await page.keyboard.type(USERS.viewer.password);
  28  |   await page.keyboard.press('Enter');
  29  |   await expect(page).toHaveURL(/\/customers/);
  30  | });
  31  | 
  32  | test('UI-UX-02 rapid switching between customers shows only the last one (no out-of-order render)', async ({ signIn, overviewPage, page }) => {
  33  |   await signIn('viewer');
  34  |   // Start loading C0002 and switch to C0020 before its data arrives; then let every request settle.
  35  |   await page.goto('/customers/C0002', { waitUntil: 'commit' });
  36  |   await overviewPage.openFor('C0020');
  37  |   await expect(overviewPage.h1).toHaveText(VIVAAN);
  38  |   await page.waitForLoadState('networkidle');
  39  |   await expect(overviewPage.h1).toHaveText(VIVAAN);
  40  |   await expect(overviewPage.main).not.toContainText(KABIR);
  41  | });
  42  | 
  43  | test('UI-UX-03 browser refresh keeps the session and re-renders the same customer', { tag: '@xb' }, async ({ signIn, overviewPage, page }) => {
  44  |   await signIn('viewer');
  45  |   await overviewPage.openFor('C0002');
  46  |   await expect(overviewPage.h1).toHaveText(KABIR);
  47  |   await page.reload();
  48  |   await expect(page).toHaveURL(/\/customers\/C0002$/);
  49  |   await expect(overviewPage.h1).toHaveText(KABIR);
  50  | });
  51  | 
  52  | test('UI-UX-04 Back after sign-out does not show the previous customer data', { tag: '@xb-desktop' }, async ({ signIn, overviewPage, page }) => {
  53  |   await signIn('viewer');
  54  |   await overviewPage.openFor('C0002');
  55  |   await expect(overviewPage.h1).toHaveText(KABIR);
  56  |   await overviewPage.signOut();
  57  |   await expect(page).toHaveURL(/\/login/);
  58  |   await page.goBack();
  59  |   await page.waitForLoadState('networkidle');
  60  |   // Either the app redirects to /login again, or the restored page must not show customer data.
  61  |   if (!/\/login/.test(page.url())) await expect(page.getByText(KABIR)).toHaveCount(0);
  62  | });
  63  | 
  64  | test('UI-UX-05 double click on "Create goal" creates exactly one goal', async ({ signIn, goalsPage, page }) => {
  65  |   const C = 'C0007';
  66  |   const name = `UX dbl ${Date.now().toString(36)}`;
  67  |   const token = await login('viewer');
  68  |   const count = async () => ((await call(`/customers/${C}/goals`, { token })).body as { name: string }[])
  69  |     .filter((g) => g.name === name).length;
  70  |   expect(await count()).toBe(0);
  71  | 
  72  |   await signIn('viewer');
  73  |   await goalsPage.openFor(C);
  74  |   await goalsPage.newGoalButton.click();
  75  |   await goalsPage.nameInput.fill(name);
  76  |   await goalsPage.typeSelect.selectOption('TRAVEL');
  77  |   await goalsPage.targetAmountInput.fill('1000');
  78  |   await goalsPage.fundedInput.fill('100');
  79  |   await goalsPage.targetDateInput.fill(isoDateFromToday(365));
  80  |   logStep('UI-UX-05: double-clicking Create goal');
  81  |   await goalsPage.createButton.dblclick();
  82  |   await expect(goalsPage.main).toContainText(name);   // list refreshed after the mutation
  83  |   await page.waitForLoadState('networkidle');
  84  |   expect(await count(), 'goals with this name persisted').toBe(1);
  85  | });
  86  | 
  87  | const RESPONSIVE = ['/customers', '/customers/C0002', '/customers/C0002/transactions', '/customers/C0002/goals'];
  88  | RESPONSIVE.forEach((route, i) => {
  89  |   test(`UI-UX-${String(6 + i).padStart(2, '0')} no horizontal page scroll on ${route} at the current viewport`, { tag: '@responsive' }, async ({ signIn, page }) => {
  90  |     await signIn('viewer');
  91  |     await page.goto(route);
  92  |     await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  93  |     await page.waitForLoadState('networkidle');
  94  |     const { scroll, viewport } = await page.evaluate(() => ({
  95  |       scroll: document.scrollingElement!.scrollWidth, viewport: window.innerWidth,
  96  |     }));
  97  |     expect(scroll, `page is ${scroll}px wide in a ${viewport}px viewport`).toBeLessThanOrEqual(viewport + 1);
  98  |   });
  99  | });
  100 | 
  101 | test('UI-UX-10 [DEF-019] mobile: the navigation menu opens and exposes Sign out', { tag: '@responsive' }, async ({ signIn, customersPage, isMobile }) => {
  102 |   test.skip(!isMobile, 'the hamburger menu only exists in the mobile layout (< md breakpoint)');
  103 |   await signIn('viewer');
  104 |   await customersPage.menuToggle.click();
  105 |   // Below 900px globals.css hides .rail with display:none (unlayered), which beats the layered
  106 |   // Tailwind `flex` utility the toggle adds, so the drawer never becomes visible.
> 107 |   await expect(customersPage.signOutButton).toBeVisible();
      |                                             ^ Error: expect(locator).toBeVisible() failed
  108 | });
  109 | 
```