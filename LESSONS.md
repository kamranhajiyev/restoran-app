# Lessons from real customer bugs

These are **questions to ask**, not rules to obey. Each one comes from a bug a
restaurant actually hit. Before finishing a change, go through the questions
that touch it.

How to use this file:

- A question that does not fit the change is skipped. Say so in one line
  ("not relevant: no network write").
- If following a lesson would break something else, **stop and ask** instead of
  forcing it. A lesson describes a past bug, not every future case.
- If a lesson turns out to be wrong or outdated, fix or delete it here.

How to write one:

- Three parts: the question in bold, one example line (customer, date, what
  broke), and `Guard:` the test or `lib/` function that stops it, or
  `none yet`.
- The question is general, so it catches the next bug of the same kind.
- The full story goes in `LESSONS-HISTORY.md`, not here.
- A new bug that fits an old question gets no new lesson: its story goes in the
  history, and the example changes only if the new one is clearer.
- `Guard: none yet` is a test still to write.

---

## 0. Every change

**Fixed or built one side? Check the other side.**
Nağd and Kart, kassa and admin, exe and browser, screen and paper, first and second, before and after.
Latte Art, 2026-10-06: Kart filled itself from Nağd, but Kart first left Nağd empty.
Guard: `tests/pay-split.test.ts`, `tests/same-numbers-every-screen.test.ts`, `tests/add-again.test.ts`, `tests/qr-order-types.test.ts`

**Can what a person types be longer than you planned for?**
Test Restoran, 2026-10-06: a note with no spaces pushed the order list off the screen.
Guard: `tests/long-note.test.ts`

**When something is turned off or deleted, is it gone from every list, and still
there where history needs it?**
Test Restoran, 2026-10-06: a deactivated courier was still in the Kuryerlər tab.
Guard: `lib/couriers`, `tests/courier-lists.test.ts`, `tests/login-events-keep-name.test.ts`, `tests/stock-trash.test.ts`

**When something points at an item deleted since, does the screen say so, or
quietly leave it out?**
Natiq, Test Restoran, 2026-10-29: Set 1 held a deleted Dolma; the menu list hid it and the kitchen never got it.
Guard: `tests/set-stations.test.ts`

**When an account or a restaurant is switched off, is it off everywhere, or only
on the screen?**
Code review, 2026-10-08: a switched-off account was logged out, but the database still took its token.
Guard: `tests/inactive-account-closed.test.ts`

**Does the database know who may do this, or only the screen?**
Code review, 2026-10-08: a cashier login could change prices from the browser.
Guard: `tests/owner-only-writes.test.ts`, `tests/shift-owner-lock.test.ts`

**Does the screen say "saved" only after the save said so?**
Code review, 2026-10-08: table edits showed "saved" while the write had failed (Supabase returns errors, it does not throw).
Guard: `tests/table-writes.test.ts`

**When an update leaves something out, does that mean "clear it" or "not
given"? And does a save of the whole list write over what someone else changed?**
Code review, 2026-10-08: a menu import with only name and price wiped every dish's cost and sizes. (Natiq, Test Restoran PR, 2026-12-16: a dish just added had no "Çəki ilə satılır" yet, so Çipura's tick saved in Düzəlt was taken as "not given" and only stuck after a few tries.)
Guard: `tests/menu-import-columns.test.ts`, `tests/station-ip-kept.test.ts`, `tests/menu-add.test.ts`

**When something is restored, does everything that left with it come back? Is
the only copy kept until the new one is saved?**
Code review, 2026-10-08: a restored dish came back without its recipe and sold without taking stock.
Guard: `tests/trash-restore.test.ts`, `tests/modifier-links-kept.test.ts`

**Does the code read a column or function that only a new migration adds? Is
that migration on production before the code reaches main?**
İXLAS CAFE, 2026-10-07: the courier list read `deleted_at`, only on testing, and every courier vanished.
Guard: none yet

**Does the code treat what happens to be on the screen as what the person asked for?**
Review, 2026-11-24: an unknown barcode took the open category for search results, and sold its only product.
Guard: `tests/barcode.test.ts` ("a code nobody knows")

**Can the button be reached? Does the list it sits in ever show the thing it is for?**
Natiq, Test Restoran, 2026-10-24: "Qaytarıldı" was only for paid courier orders, on a list that shows only open ones; the Hesabat line it fed always read 0.
Guard: `tests/history-report.test.ts`

## 1. Bad internet (most of our bugs)

Restaurants' internet drops for a few seconds at a time, often mid-action.

**Can this write arrive before something it depends on?**
Latte Art, 2026-10-04: a payment reached the server before its order and was refused.
Guard: `tests/offline-net.test.ts`, `tests/exe-till.test.ts`

**Can what this write points to be gone by the time it arrives?**
Code review, 2026-10-08: an order on a deleted table was refused forever and held every payment behind it.
Guard: `tests/deleted-table-order.test.ts`

**If this fails, does the till save the failure and stop trying?**
A saved "no" was replayed forever, so the order could never be paid. Save only an answer that will not change.
Guard: `tests/update-order-status.test.ts`

**Is it safe if this runs twice?**
Lost replies mean the till sends the same thing again; paying twice must not charge twice.
Guard: `tests/exe-till.test.ts`, `tests/stock-safety.test.ts`, `tests/pending-return.test.ts`

**Did it happen, but the "done" got lost?**
Code review, 2026-10-08: a kitchen ticket printed, the report was lost, and it printed again.
Guard: `lib/printed-jobs`, `tests/print-once.test.ts`

**If the internet drops halfway through, what is left behind?**
Test Restoran, 2026-09-14: an order reached the server with no dishes.
Guard: none yet

**Can anything get lost?**
An outage once deleted the orders it was meant to hold. A queued order is never thrown away silently.
Guard: none yet

**When does a waiting write get sent again?**
Sales sat for minutes waiting for the next timer; a queue needs a retry that keeps going.
Guard: none yet

**If this read fails, does the screen take the failure as the answer?**
Code review, 2026-10-08: admin's menu reload failed, became [], and the next edit deleted every dish.
Guard: `lib/keep-on-fail`, `tests/keep-on-fail.test.ts`, `tests/failed-read-not-empty.test.ts`, `tests/menu-wipe.test.ts`

**Is a server that failed read as a server that said no? Does every part of a
sum load, not just the first?**
Code review, 2026-10-08: the queue dropped payments on a 502.
Guard: `tests/sync-server-error.test.ts`, `tests/shift-close-money.test.ts`

**Whose clock says when this happened?**
Code review, 2026-10-08: a sale paid offline at 23:50 counted in the next day, stamped on arrival.
Guard: `lib/client-time`, `tests/client-time.test.ts`

**What does "online" mean here? Does every network call have a timeout?**
Code review, 2026-10-08: "Növbəni aç" had no timeout, and two drains sent each write twice.
Guard: `tests/sync-server-error.test.ts`

## 2. Exe and browser

**Does this work in both the exe and the browser till?**
They take different paths (exe: local database and `pay:` replay; browser: IndexedDB queue).
Guard: `tests/exe-till.test.ts`, `tests/link-order-via-server.test.ts`, `tests/browser-usb-kitchen.test.ts`

**Does the exe hold this data itself? If not, does the request go out through the
machine (`siteGet`, `tillPost`), not a page fetch that never leaves it?**
Natiq, Test Restoran PR, 2026-11-24: the exe looked for a receipt inside its own files, so Qaytarma said "tapılmadı" for a paid sale.
Guard: `tests/return-money.test.ts` ("tillFetch is only used for what the till holds itself")

**When the exe comes back to the front, can the page take a click?**
Latte Art, 2026-10-09: Kart would not take a click until the payment sheet was reopened.
Guard: `lib/exe-focus`, `tests/exe-focus.test.ts`

**Does something the browser gives for free (right click, paste, back) also exist in the exe?**
Till setup, 2026-12-12: right click did nothing in the exe, so the till link could only be pasted with Ctrl+V.
Guard: `tests/exe-paste.test.ts`

**When the page itself dies, does the till come back by itself, and is the reason
written down?**
İXLAS CAFE, 2026-12-23: the exe's window kept turning white until it was closed and opened, and nothing said why.
Guard: `tests/exe-crash.test.ts`

**After a release, can we see which tills really have it?**
Release 0.5.10, 2026-12-25: nobody could say which restaurants had updated, only how many times the exe was downloaded.
Guard: `tests/till-version.test.ts`, `tests-db/till-version.test.ts`, `npm run till-versions`

**If an update stops halfway, what is left on the customer's PC: icon, files, settings?**
Customers, 2026-12-12: after an exe update the desktop icon was sometimes gone; an update never makes it again, only keeps the old one.
Guard: `tests/desktop-shortcut.test.ts`

**Can every printer be connected the ways the hardware comes: USB and LAN?**
Customer, 2026-10-30: the sexes printed by IP, but the exe's receipt printer was USB only.
Guard: `tests/android-print.test.ts` ("the exe")

**When several devices can take the same job, does only one that can do it take
it?**
Natiq, Test Restoran PR, 2026-11-23: a phone open beside the exe took USB kitchen slips it could not print; they came out 1-3 minutes late.
Guard: `ownsUsbTickets`, `tests/usb-tickets-owner.test.ts`

**When something fails, is the person told within seconds, on every kind of
till (logged in, link only, exe, phone)?**
Natiq, 2026-12-01: printer off, three orders sent, and the red "Sexə çıxmadı" never showed; it waited for five tries and needed a login.
Guard: `lib/print-failed`, `tests/print-failed.test.ts`, `tests-db/printing.test.ts`

**Does a warning the person closed stay closed after a restart, and does it
stop once the thing it warns about is over (paid, cancelled)?**
2026-12-07: after x, "Sexə çıxmadı" came back at every start of the program, even for a paid order.
Guard: `loadDismissed`, `tests/print-failed.test.ts` ("leaves out a paid or cancelled order")

**When a quick first try fails but a slower backup still runs, does the
warning wait for the backup's answer?**
Natiq, 2026-12-07: the till's own print at a slow USB printer failed, "Sexə çıxmadı" showed, and the queue printed the ticket a moment later.
Guard: `settleMissed`, `tests/print-failed.test.ts` ("a miss at this till waits")

**When a setting is left empty, does the code do nothing, or quietly pick a
default the owner never chose?**
2026-12-07: a dish with no sex went to the first sex, so "Sexə çıxmadı" showed for it whenever that printer was off.
Guard: `tests/set-stations.test.ts` ("a dish with no sex goes nowhere"), `tests/print-failed.test.ts`

**Does this hold a device, file or port that another program on the same PC
also needs? Take it for the job and let go after.**
Ani Coffeeshop, 2026-11-18: the till open in Chrome held the USB printer, so the exe could not print.
Guard: `tests/android-print.test.ts` ("shares the USB printer")

**Does the exe need anything on the PC that a fresh Windows does not have?**
Xan İzqara 2, 2026-11-19: the driver tool needed Visual C++, so no driver prompt and the USB printer never paired.
Guard: `tests/winusb-static-runtime.test.ts`

**Does this change anything on the PC that is not ours? Pick it by a list of
what is ours, never by a list of what to skip.**
Kitabçı, 2026-12-01: the exe swapped the driver of every USB printer but a few office brands, so their Epson stopped printing for students.
Guard: `lib/usb-receipt-printer`, `tests/usb-receipt-printer.test.ts`

**Does every part of a build talk to the same server: the site it syncs with and
the database it listens on?**
Natiq, 2026-11-23: a test exe synced with the preview site (testing) but was exported with production's Supabase, so it never heard a new order and waited 1-3 minutes.
Guard: `tests/pick-database.test.ts`

**Has the paper been read off a real printer, not only off a screen image?**
Natiq, 2026-11-23: kitchen tickets in heavy bold at small sizes looked fine on screen but ran together on paper.
Guard: `tests/kitchen-ticket-type.test.ts`

**When data refreshes in the background, does a screen someone is reading start
over?**
Exe, 2026-10-08: every 5-minute pull reloaded Tarixçə back to the top.
Guard: `keepSettings`, `tests/keep-settings.test.ts`

**Does something made on this screen look the same as it will after a reload?**
Test Restoran, 2026-10-14: a quick-added set opened in Düzəlt with no Set button until refresh.
Guard: `tests/set-items.test.ts`

**Does a new screen or printout use the same words the till already uses?**
Test Restoran, 2026-10-24: the Hesabat printed "Ləğv" and "Qaytarma" for orders the till calls "ödənişsiz bağlanan".
Guard: `tests/history-report.test.ts`

**When a safety rule blocks an action, does the screen offer to do the blocked part too (after saying what it will remove), instead of sending the user to do it by hand?**
Test Restoran, 2026-10-24: a hall with tables could not be deleted; the owner had to remove every table one by one.
Guard: `tests/hall-delete.test.ts`

**A screen keeps its own copy of the menu (or any list). When it meets an id
that copy does not hold, does it fetch again, or hide the thing?**
Natiq, Test Restoran, 2026-10-29: a set made after the sex screen opened showed at no sex.
Guard: `tests/set-stations.test.ts`

**Does an action on one device reach the others on the same login? When the
server stops taking a login, does the screen say so?**
Natiq, Test Restoran, 2026-10-21: Çıxış on the laptop logged out the phone till too; its kitchen tickets stopped with no message.
Guard: `tests/login-lost.test.ts`

**Does this lean on something only some devices have — a font, a driver, a
codepage, a newer browser? Does the page bring its own?**
Natiq, Test Restoran, 2026-10-21: the Android phone printed "Pivə" as "Piv□"; its font has no ə. (2026-10-22: a Chrome 101 phone could not load the APK at all. 2026-10-23: a Huawei tablet would not even install it.)
Guard: `lib/ticket-font`, `tests/ticket-font.test.ts`, `lib/dates.ts`, `tests/dates.test.ts`, `lib/android-browsers.mjs`, `tests/android-old-phones.test.ts`, `tests/android-update.test.ts`

**When the till hears "something changed", does it fetch every kind of change
(new, edited, closed), or only new things?**
Natiq, Test Restoran, 2026-11-27: an open order deleted in admin printed LƏĞV at once but stayed on the exe's screen ~5 minutes, until the sweep. (2026-12-01: a dish removed on the APK did the same on the exe.)
Guard: `tests/pull-new-orders.test.ts` ("closes what was closed elsewhere", "brings in orders changed elsewhere")

**After the exe/APK downloads its copy again, does every screen value read
from that copy get read again, or only some?**
Kamran, Test Restoran, 2026-12-01: Xidmət haqqı switched on in admin reached the APK only after a restart; Kassa and tables were re-read after a pull, the charge was not.
Guard: `tests/service-charge.test.ts` ("reads Xidmət haqqı again after a pull")

## 3. Money

**Can the screen calculate a total from data that has not loaded yet?**
A bill that had not loaded could be paid at 0.00.
Guard: none yet

**Are amounts rounded to 0.01 before comparing?**
6.40 + 1.20 could not be paid at its own total.
Selling by weight, 2026-12-16: 2.70 ₼ × 0.350 kq showed 0.94 on the line and 0.95 in Cəmi; each line now rounds once, in `lib/weight` lineMoney.
Guard: `tests/order-format.test.ts`, `tests/pay-split.test.ts`, `tests/statistics.test.ts`, `tests/sell-by-weight.test.ts`

**Does every way money moves show up in the shift and day totals?**
Cash, card, courier cash, courier card, courier debt, deletes, refunds. Courier money once never reached the day's cash.
Guard: `tests/history-totals.test.ts`, `tests/kassa-courier.test.ts`

**Is this money already hidden inside another number? Then show it, and take it off only once.**
Xan İzqara 2, 2026-12-06: 260 ₼ of shift Məxaric was in no expense total, only netted inside the shift's cash line.
Guard: `tests/finance.test.ts` ("the shift's Məxaric in Maliyyə")

**Does this machine hold all of it, or only its own part?**
Code review, 2026-10-08: with two tills, a shift's Terminal figure counted on the machine was short.
Guard: `tests/shift-sales-source.test.ts`

**Is this number counted by the one shared function, or worked out again here?**
Test Restoran, 2026-10-06: a delivery paid back in cash was Nağd in Tarixçə but Kuryer in Kassa.
Guard: `lib/history-shifts`, `tests/history-shifts.test.ts`, `tests/same-numbers-every-screen.test.ts`, `tests/one-order-total.test.ts`, `lib/statistics`, `lib/shift-cash`, `tests/statistics.test.ts`

**Does the export add up to the same money as the screen?**
Code review, 2026-10-08: Excel's total counted deleted orders.
Guard: `excelMoney`, `tests/one-order-total.test.ts`

**Is a label naming the number it really shows?**
Latte Art, 2026-10-06: the Terminal box said "kart satışı" but holds older courier card payments too.
Guard: none yet

**Does an "all good" mark check everything it sums up?**
Latte Art, 2026-10-07: a shift said "Dəqiq ✓" while the terminal was 1 ₼ short.
Guard: `lib/shift-check`, `tests/shift-check.test.ts`

**Once something is finished, can a late copy of it write over the result?**
Code review, 2026-10-09: a second close of a shift replaced the counted cash of the first.
Guard: `tests/shift-close-money.test.ts`, `tests/shift-owner-lock.test.ts`

**Which day does this belong to?**
A business day ends at the company's `work_close` in its own timezone, not at midnight or in UTC.
Guard: `lib/business-day`, `tests/keep-settings.test.ts`, `tests/statistics.test.ts`

**When money or goods go back, does it come to exactly what came in: after a
discount, in parts, and when the sale is deleted later, or restored and deleted again?**
Review of Qaytarma, 2026-11-24: 2.00 paid gave back 2.01, and deleting a returned sale put its goods into stock twice. Customer, 2026-11-27: each restore + delete gave back 4, then 8, then 12.
Guard: `tests/return-money.test.ts`, `tests-db/returns.test.ts`, `tests/sale-void-once.test.ts`, `tests-db/stock.test.ts`

**When a paid period is extended late, does it start where the old one ended, or today?**
Superadmin, 2026-12-12: an abunəlik that ended on the 5th, paid on the 10th, got 1 ay from the 10th: five free days.
Guard: `extendExpiry`, `tests/subscription.test.ts`

**Does a warning stop warning once the problem gets old?**
Superadmin, 2026-12-12: Şaurma had no orders since 23 Nov; Hesabat only warned for 1–8 days, so on 9 Dec it said nothing.
Guard: `tests/health-report.test.ts`

**Can this box take more than the bill, and where does the extra go?**
İXLAS CAFE, 2026-11-01: 6.01 by card on a 6.00 bill was booked as card income; cash gives change, a card does not.
Guard: `cardOverBill`, `tests/pay-split.test.ts`

## 4. Database

**Does this sum read every row, or only the first 1000 the server sends?**
İXLAS CAFE, 2026-11-01: 819 courier orders in a month; courier debts read in one go would soon miss deliveries.
Guard: `lib/read-all`, `tests/courier-balances.test.ts`, `tests/supplier-debt.test.ts`

**Has this been run on "restoran testing" first?**
Production only when the owner says so, each time.
Guard: none (a rule, see `AGENTS.md`)

**Does a trigger hide its own errors? Who will see the failure, and what can
they do about it?**
Code review, 2026-10-08: `apply_stock_on_payment` swallowed errors, so stock damage left no trace.
Guard: `tests/stock-failures.test.ts`, `tests/stock-safety.test.ts`

**Can a save that lost its reply be pressed again?**
Code review, 2026-10-08: a stock receipt pressed twice was recorded twice.
Guard: `tests/stock-safety.test.ts`

**Who can call this without logging in, and what does it give them?**
Code review, 2026-10-08: a company id alone gave out orders, phone numbers and staff through /api/public-*.
Guard: `supabase/checks/anon_reach.sql` (must be empty), `tests/anon-doors.test.ts`, `tests/closed-by-default.test.ts`, `tests/public-rpcs-closed.test.ts`, `tests/till-read-auth.test.ts`

**When one part of a row must be public, what else in that row goes out with it?
And what does a login with no restaurant see?**
Production check, 2026-12-25: the QR menu needs a restaurant's name and logo, but the same row gave anyone every customer's owner, phone and end date.
Guard: `tests/private-company-details.test.ts`, `tests-db/strangers.test.ts`, `supabase/checks/anon_reach.sql`

**When a door closes to anon, who was still walking through it?**
Parviz, 2026-10-17: the browser link till still inserted orders with the public key; every new order failed.
Guard: `tests/link-order-via-server.test.ts`

**Is every query, queued write and live listener scoped to one company?**
Usage review, 2026-10-14: the till and admin heard every restaurant's changes.
Guard: `lib/company-changes`, `tests/company-changes.test.ts`

**If ten changes arrive at once, does the screen download ten times? Does it
read only the part that changed?**
Production logs, 2026-10-07: every change re-downloaded 200 orders; most of the egress.
Guard: `lib/coalesce`, `lib/data-refresh`, `tests/refresh-burst.test.ts`, `tests/data-refresh.test.ts`

**Can the public key read or change this table? And does anything that needs
it run as the caller?**
Code review, 2026-10-08: anyone could reset order numbers; locking the table alone broke numbering.
Guard: `tests/order-counters-locked.test.ts`

**Could this break when two tills work offline at once? Does a number a till
picks alone hear what the others used?**
Test Restoran, №3436, 2026-09-19: two tills picked the same order number and the sale was refused.
Guard: `tests/order-number-taken.test.ts`, `tests/till-peers.test.ts`

**When a screen hides a field for one kind of item, does the database still
refuse it?**
Test Restoran, 2026-10-14: Ayran (Məhsul) kept an old recipe and never appeared in Anbar.
Guard: `tests/product-takes-itself.test.ts`

**When a change sets something up by itself, does changing it back take that
down?**
Natiq, Test Restoran, 2026-10-16: Dolma turned back into a Yemək kept its Anbar row.
Guard: `tests/kind-change.test.ts`

**Does every shape of a sale reach the stock: alone and inside a set, with
sizes and without, Məhsul and Yemək?**
Owner question, 2026-10-17: "Fanta 0.5L" inside a set took no stock.
Guard: `tests/set-variants.test.ts`, `tests/set-stock.test.ts`, `tests/set-items.test.ts`

**Does a rule that fires on a change look at what the thing was before, or only
at what it became?**
Natiq, 2026-11-23: deleting a paid order from admin, even an old one, printed LƏĞV in the kitchen.
Guard: `tests/cancel-slip-closed-order.test.ts`, `tests-db/printing.test.ts`

**Is it still fast on the biggest restaurant, logged in as its owner? Does a
row rule call a function once per row?**
İXLAS CAFE copy, 2026-12-15: 6 months of Statistika took 5.2 s (limit 8 s) because the orders rules asked "whose company?" per row.
Guard: `tests/orders-rls-once.test.ts`

## 5. Screens

**Does anything open inside a box that cuts off what sticks out (a card, a list
that scrolls, rounded corners)?**
Kamran, Test Restoran, 2026-11-02: the "⋯" menu on an order row was cut off at the edge of the list's new white card.
Guard: `tests/order-row-menu.test.ts`

**Did you see the change on the screen, or only in the code?**
Kamran, Test Restoran, 2026-11-02: a new background colour passed every test and never reached the page.
Guard: none yet

**Is the same look (colours, labels) kept in two places that can drift apart?**
Kamran, Test Restoran, 2026-11-02: admin kept its own copy of the status colours; "gözləyir" took the brand colour and vanished on a dark brand.
Guard: `tests/status-colours.test.ts`

**Does a style with no value of its own (`border-b`) fall back to something
sensible?**
Kamran, Test Restoran, 2026-11-02: plain borders drew black across the order list after Tailwind 4.
Guard: `tests/border-colour.test.ts`

**Does the screen still fit on a small till monitor (1024px, side menu open)?**
Customer till, 2026-11-03: fixed-width buttons took the order table's width; "Sifariş" shrank to nothing and its heading overlapped "Durum".
Guard: `tests/order-row-narrow.test.ts`

**What a phone hides (`hidden md:block`), does it still show somewhere else?**
Xan İzqara 2, 2026-12-06: the owner's phone showed the admin order list with no time at all; the Vaxt column was desktop-only.
Guard: `tests/admin-phone-time.test.ts`

**Does the top bar fit a 375px phone with every button an account can have
(məkan, terminal, install)?**
Xan İzqara 2, 2026-12-06: the admin top bar was ~40px too wide; the page slid sideways and cut the order totals.
Guard: `tests/admin-phone-header.test.ts`

**When a shared part changes how it is drawn, does every paper or screen that
uses it still draw whole?**
Kamran, test, 2026-11-22: the Qaytarma slip shared the receipt's item columns; with the new paper it printed only the items, no name, total or refund line.
Guard: `tests/paper.test.ts` ("every line of a paper is drawn")

**Who reads this text: staff or the guest? Does it reach only them?**
Natiq, 2026-11-22: the seller's Şərh for the cook ("az duzlu") printed on the customer receipt and bill.
Guard: `tests/paper.test.ts` ("a dish's Şərh stays off the guest's paper")

**With the longest list a customer has, do the buttons stay on the screen, or
does the whole page scroll them away?**
Orman Fish, 2026-12-19: with 73 dishes in a category, search, categories, cart and "Sifariş ver" scrolled off the top.
Guard: `tests/menu-scroll.test.ts`

**When two buttons lead to the same thing, do both do the same thing?**
MY WAY, 2026-12-13: tapping the red table 8 made a second order beside the open №223 instead of adding to it, as Düzəliş does; the dish went to the kitchen twice.
Guard: `tests/table-tap.test.ts`

## 6. Before shipping, try it like a restaurant would

- Turn the internet off in the middle of the action, then back on.
- Press the button twice quickly.
- Reload the page halfway through.
- Do it in the exe and in the browser.
- Check that the shift total still matches the orders.
