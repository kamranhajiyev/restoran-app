# Lessons: the full stories

The long version of each bug behind `LESSONS.md`. Not read before every change;
add the story of each new customer bug at the end of its section.

## 0. Every change

**Fixed or built one side? Check the other side.**
Nağd and Kart, kassa and admin, exe and browser, first and second, before and
after. Latte Art, 2026-10-06: Tarixçə was fixed but admin still counted shifts
its own way; Kart filled itself from Nağd, but clicking Kart first left Nağd
empty ("Çatışmır 8.00"). Code review, 2026-10-31: the order-type QR refused a
table type on a link without a table ("pick_table"), but not the other way:
?type=takeaway typed onto a table's link took the order at takeaway prices,
without Masa's +% or Xidmət haqqı (`lib/guest-order.ts`).

**Can what a person types be longer than you planned for?**
Notes, names, addresses: no spaces, hundreds of characters. Test Restoran,
2026-10-06: a note with no spaces pushed the order list off the screen. The
ticket cut it; the screens did not.

**When something is turned off or deleted, is it gone from every list, and still
there where history needs it?**
Pickers, tabs, filters, reports, old orders. One shared rule decides each list
(`lib/couriers`). Test Restoran, 2026-10-06: a deactivated courier was gone from
the new-order picker but still in the seller's Kuryerlər tab, and a courier with
orders could not be deleted at all. Test Restoran, 2026-10-14: the same for a
table with past orders, and for Rasim, whose two July logins in Girişlər were
linked to him; a login now keeps the name it was made under. Natiq, Test
Restoran, 2026-10-16: Anbar's delete was a real delete, refused for anything
ever used, and it would have left receipts not adding up; an inqrediyent now
goes to the Zibil qutusu (`20261027_stock_item_trash.sql`).

**When something points at an item deleted since, does the screen say so, or
quietly leave it out?**
A set, a recipe, a link: the thing it names can be deleted under it. Natiq, Test
Restoran, 2026-10-29: Set 1 (Ayran + Dolma) still held a Dolma that had been
deleted and made again. The menu list left the missing part out, so the set
read "Ayran × 1" and nobody noticed; when sets started going to each part's
sex, the bar got the Ayran and the kitchen got nothing. Now the list shows
"Silinmiş məhsul" in red, and the form will not save a set holding one.

**When an account or a restaurant is switched off, is it off everywhere, or only
on the screen?**
Logging the screen out is not taking the key back. Code review, 2026-10-08:
a deactivated user or restaurant was logged out of the app, but the database
and the server routes still took its token (`get_my_company_id` never checked
"active"). Now the database finds no company for an account that is off
(`20261010_inactive_accounts_closed.sql`) and `requireAuth` refuses it too.

**Does the database know who may do this, or only the screen?**
Hiding a button is not a rule. Code review, 2026-10-08: cashier and kitchen
logins only saw their own screens, but the database checked "same restaurant",
never "owner", so either could change prices, tables, couriers and stock, or
delete orders, from the browser. Setup writes now need the owner
(`20261011_owner_only_writes.sql`). A new admin-only table or function goes on
that list, and `tests/owner-only-writes.test.ts` fails if the till starts to
need one.

**Does the screen say "saved" only after the save said so?**
Supabase returns its errors, it does not throw them; a `try/catch` around it
catches nothing. Code review, 2026-10-08: table edits, hall moves and drags
showed "saved" while the write had failed.

**When an update leaves something out, does that mean "clear it" or "not
given"?**
Only a field the sender really sent may change. Code review, 2026-10-08: a menu
import with only name and price wiped every matched dish's cost and sizes and
showed hidden dishes again, because a missing column read as empty.
The other way round: a save that sends back the whole list writes old values
over what someone else changed meanwhile. The same day, admin's station save
undid a printer IP just set at the till, and kitchen tickets stopped.

**When something is restored, does everything that left with it come back?**
And is the only copy kept until the new one is saved? Code review, 2026-10-08:
deleting a dish deleted its recipe (cascade); "Bərpa et" brought the dish back
without it, so it sold without taking stock and nothing said so. Restore also
threw the trash copy away before saving the dish, and a link to a deleted
modifier set made the menu save drop every dish's sets. Deleting from the trash
removed the photo before the row, so a failed delete left a dish with a broken
picture, and the photo of a duplicate's original went with it.

**Does the code read a column or function that only a new migration adds? Is
that migration on production before the code reaches main?**
A failed read shows an empty list, not an error. İXLAS CAFE, 2026-10-07: the
courier list asked for `deleted_at`, the migration was only on testing, and
every courier vanished from the seller page, admin and exe.

**Can the button be reached? Does the list it sits in ever show the thing it
is for?**
Natiq, Test Restoran, 2026-10-24: the Hesabat printed "Kuryerdən geri alınan
(0)" and he could not find how to make it anything else. The "Qaytarıldı"
button (2026-09-05) sat on the order row only for a paid courier order, but
that list shows open orders only, so no one ever saw it. Deleting the order on
the admin page already takes it off the sales and the courier's debt, so the
button, its dialog and the Hesabat line were removed instead of moved; such an
order now counts under "Ödənişsiz bağlanan".

## 1. Bad internet (most of our bugs)

Restaurants' internet drops for a few seconds at a time, often mid-action.

**Can this write arrive before something it depends on?**
A payment reached the server before its order and was refused (Latte Art
№4171/№4172, 2026-10-04; №3867, 2026-09-26). If an earlier write for the same
order is still waiting, a later one usually has to wait behind it.

**Can what this write points to be gone by the time it arrives?**
A queued write is sent minutes or hours later; the owner may have deleted the
table, dish or courier meanwhile. Code review, 2026-10-08: an order on a deleted
table was refused, retried forever, and held every payment behind it. It now
arrives without the table (or deleted seller, or courier). Losing a detail
beats losing the sale.

**If this fails, does the till save the failure and stop trying?**
A saved "no" was replayed forever, so the order could never be paid. Only save
an answer that will not change. "Order not found yet" can change.

**Is it safe if this runs twice?**
Lost replies mean the till sends the same thing again. Paying twice must not
charge twice, and adding items twice must not double them.

**Did it happen, but the "done" got lost?**
Paper cannot be taken back. Code review, 2026-10-08: a kitchen ticket printed,
its "printed" report was lost, and two minutes later it printed again. Remember
the done thing locally before telling the server (`lib/printed-jobs`).

**If the internet drops halfway through, what is left behind?**
A send that died halfway was told it had already arrived, and an order reached
the server with no dishes (Test Restoran, 2026-09-14).

**Can anything get lost?**
An outage once deleted the orders it was meant to hold. A queued order must
never be thrown away silently.

**When does a waiting write get sent again?**
Sales sat for minutes waiting for the next timer. Anything queued needs a retry
that keeps going until it is sent.

**If this read fails, does the screen take the failure as the answer?**
"Failed" is not "empty" and not "closed". Keep what is on screen, and keep where
the seller is (`lib/keep-on-fail`). Test Restoran, 2026-10-06: on a blip the till
jumped to Sifarişlər, showed "Növbəni aç", lost the category the seller was in,
or blanked the menu. Code review, 2026-10-08: a route that answers its own
failure with 200 and an empty list is the same bug on the server — the exe saved
an empty staff list over its own, and nobody could sign in with a PIN.
The same day, worse: admin's menu reload failed, the menu became [], and the
next edit saved that list, which deletes every dish not in it. A failed read
must never reach a save that removes what is missing (`saveMenu` now refuses).
Statistics showed 0 ₼ for a failed day and cached it; the kitchen screen stayed
empty after a failed first load and never tried again. A filter against a list
that failed to load is the same bug: saving a dish dropped every modifier set
not in the (empty) list of sets.

**Is a server that failed read as a server that said no?**
A 5xx, a timeout, a revoked link or an unknown company will change; a refusal
will not. Code review, 2026-10-08: the queue dropped payments on a 502, on a
new till link, and every write of a signed-in exe (`lib/sync.ts`); closing a
shift on a failed sales read saved 0 ₼ as its takings. Code review, 2026-10-09:
the signed-in path still took a failed courier card read as 0, and the shift
closed with its Terminal figure short. Every part of a sum must load, not just
the first.

**Whose clock says when this happened?**
A write that waited in the queue arrives late. Stamped on arrival, a sale paid
offline at 23:50 counted in the next shift and the next day. Code review,
2026-10-08: the till now sends its own time (`lib/client-time`).

**What does "online" mean here?**
`navigator.onLine` says "wifi exists", not "the server is reachable". Every
network call needs a timeout, or one hung request freezes everything behind it.
Code review, 2026-10-08: the queue's send, the direct send and "Növbəni aç" had
none, and two drains could run at once and send each write twice.

## 2. Exe and browser

**When the page itself dies, does the till come back by itself, and is the reason
written down?**
İXLAS CAFE, 2026-12-23: the exe's window turned white several times; closing and
opening it helped each time. Production had every order, with no gap in the
numbers and nothing refused. The exe had no handler for a dead page process and
kept no log, so the cause is NOT known yet. `electron/crash-recovery.ts` now
loads the page again after a crash, repaints after sleep or a graphics crash,
and writes `crash-log.txt`. When it happens again, read that file: "page process
gone" is a crash; "page loaded" with nothing before it is Ctrl+R on a page that
was alive but not drawn (graphics driver, try `--disable-gpu`).

**Does this work in both the exe and the browser till?**
They take different paths (the exe has a local database and a `pay:` key
replay; the browser has its own IndexedDB queue). A fix in one path often
misses the other.
2026-10-30: a sex set to "USB" printed on the till's receipt printer only in
the exe and the Android app; in the browser till nothing collected its
tickets, so a café with one USB printer got the receipt and no kitchen slip.
The browser now collects those sexes' tickets, and only theirs, and only with
a USB printer plugged in (`lib/print-claim.ts`).

**When the exe comes back to the front, can the page take a click?**
Windows can give the window focus back without its page. Latte Art, 2026-10-09:
sometimes the payment sheet opened with Nağd not selected, and Kart would not
take a click until the sheet was closed and opened again (`lib/exe-focus`).

**When data refreshes in the background, does a screen someone is reading start
over?**
A re-read that says the same thing must not count as a change. Exe, 2026-10-08:
every 5-minute pull re-read the company settings into a new object, and Tarixçə
reloaded on it — "Yüklənir...", back to the top (`keepSettings`).

**Does something made on this screen look the same as it will after a reload?**
Where "not loaded" and "empty" mean different things, a new item is empty.
Test Restoran, 2026-10-14: a set made from the quick-add row opened in Düzəlt
with no Set button and no contents until the page was refreshed (`submitQuickAdd`).

**A screen keeps its own copy of the menu (or any list). When it meets an id
that copy does not hold, does it fetch again, or hide the thing?**
Natiq, Test Restoran, 2026-10-29: he deleted Set 1, made it again and sold it.
The sex screens had loaded the menu before, and learn of changes only over
realtime; with the socket quietly down they kept refreshing orders but never
the menu. A dish the screen did not know went to no sex, so Mətbəx showed the
Plov from Set 2 and Bar the Fanta, and the new set's Dolma and Ayran showed
nowhere, while the database, reading the live menu, would have printed them.
Now an order naming a dish the screen does not know reloads the menu, once per
id (`unknownMenuIds` in `lib/stations.ts`).

**Does an action on one device reach the others on the same login? When the
server stops taking a login, does the screen say so?**
Natiq, Test Restoran, 2026-10-21: the laptop exe and the Android phone till were
both signed in as "owner". Çıxış on the laptop called `signOut()`, whose default
ends the account's login everywhere. The phone kept its last pass for about two
hours, then the server answered every ticket claim with 401; the queue logged it
and asked again every 15 s, so kitchen tickets piled up while the screen looked
fine and the printer took the blame. Logout is now this device only, and a 401
the till cannot refresh away sends it to the login screen.

**Does this lean on something only some devices have — a font, a driver, a
codepage? Does the page bring its own?**
Natiq, Test Restoran, 2026-10-21: tickets are drawn as a picture with the
device's monospace font (`lib/raster.ts`), because no printer codepage has ə.
Windows has Consolas, so the exe printed fine. The Android phone has none of the
named faces, and its fallback has no ə: "Pivə" came out "Piv□", "ÖDƏNİLƏCƏK"
lost every Ə, on the HESAB and the Bar ticket alike. The page now carries DejaVu
Sans Mono Bold (`public/fonts`), placed after the system faces so the exe's
tickets do not change, and every ticket waits for it before drawing.

Natiq, Test Restoran, 2026-10-24: the printed Hesabat read "2026-10-24 13:15"
though the code asked for `toLocaleString('az-AZ')`. Chrome and the exe carry no
Azerbaijani date data and fall back to year first; Node has it, so the tests
passed. Every date now goes through `lib/dates.ts`, which puts day, month, year
in order itself ("24.10.2026 13:15").

**Can every printer be connected the ways the hardware comes: USB and LAN?**
Customer, 2026-10-30: the kitchen and bar sexes were set up by IP and printed,
but the receipt printer was on the LAN too, and the exe had no place to type its
IP: "Yazıcı seç" only looked for USB. The Android app already asked for an IP,
because it has no USB, but through window.prompt, which the exe does not have.
Now "Yazıcı seç" in the exe asks "USB" or "IP (şəbəkə)" in the till's own popup,
remembers the answer, and an IP printer prints over the same socket as the sexes.

**Does this hold a device, file or port that another program on the same PC
also needs?**
Ani Coffeeshop, 2026-11-18: the till was open in Chrome and in the exe on the
same PC. With WinUSB only one program can hold a USB printer, and the till
opened it on page load and kept it until the page closed. Whichever opened
first won; the other showed "Yazıcı seç" and printed nothing. Now
`lib/printer.ts` opens the printer for each print and closes it straight after
(as Poster's exe does), and waits and tries again if the other program is
printing at that moment.

## 3. Money

**Can the screen calculate a total from data that has not loaded yet?**
A bill that had not loaded could be paid at 0.00.

**Are amounts rounded to 0.01 before comparing?**
6.40 + 1.20 could not be paid at its own total.

**Does every way money moves show up in the shift and day totals?**
Cash, card, courier cash, courier card, courier debt, deletes and refunds.
Courier money once never reached the day's cash.

**Does this machine hold all of it, or only its own part?**
The exe's database has every order but only the courier payments it took.
Code review, 2026-10-08: with two tills, a shift's Terminal figure counted on
the machine was short; it now asks the server when nothing is unsent.

**Is this number counted by the one shared function, or worked out again here?**
A sale belongs to the shift or range it was made in; a courier paying back an
older order is money arriving (drawer, terminal), not a sale. Every sales box
counts with `lib/history-shifts`. Test Restoran, 2026-10-06: a 28 ₼ delivery
paid back in cash was Nağd in Tarixçə but still Kuryer in Kassa (seller and
admin), which had its own formula; Statistika had a third.

**Does the export add up to the same money as the screen?**
An owner sums the columns. Code review, 2026-10-08: Excel's total counted
deleted orders, and its Nağd and Kart left out courier money, which the screen
counts (`excelMoney`).

**Is a label naming the number it really shows?**
Latte Art, 2026-10-06: the Terminal box said "kart satışı" but holds courier
card payments for older shifts too, so it is "kart məbləği".

**Does an "all good" mark check everything it sums up?**
A badge on a collapsed row stands for the whole row. Latte Art, 2026-10-07: a
closed shift said "Dəqiq ✓" because cash matched, while the terminal was 1 ₼
short on card; it showed only after opening the row. `lib/shift-check` checks
both.

**Once something is finished, can a late copy of it write over the result?**
Paid orders and closed shifts are final. Code review, 2026-10-09: a second close
of a shift (another till, or one that was offline) replaced the counted cash of
the first. Write only while it is still open, and answer the late one "done".

**Which day does this belong to?**
A business day ends at the company's `work_close` in its own timezone, not at
midnight or in UTC.

**Can this box take more than the bill, and where does the extra go?**
İXLAS CAFE, 2026-11-01, found while checking a month of their numbers against
the database: orders #477, #2756 and #2874 were paid 6.01, 2.61 and 6.51 by card
on bills of 6.00, 2.60 and 6.50. The sheet takes extra cash back as change
(Qaytarılacaq), but change comes only out of cash, so extra on the card was
saved as card income and Kart in Statistika and Kassa was over by a qəpik each
time. The sheet now refuses Kart above the bill ("Kart hesabdan çox ola
bilməz"). The same check found the drawer saved as 0.09999999999999432 instead
of 0.10; `expectedCash` (`lib/shift-cash`) now rounds to the qəpik, and so do
the card sales a shift saves (`cardSalesToSave`, was 215.79999999999995). The
review after it found admin's payment edit comparing an unrounded cash + card:
6.40 + 1.20 on a 7.60 order was refused as too much (`paymentTooMuch`).

## 4. Database

**Courier debts from one read of 1000 rows** (İXLAS CAFE, 2026-11-01, caught
before it hit). A courier's Borcu is every delivery closed on him less every
payment, all-time. lib/store and /api/public-couriers each read those orders
in a single request, and the server answers at most 1000 rows. İXLAS had 819
paid courier orders after its first month; on the testing copy one read of its
orders returned 1000 of 4325. Past 1000, deliveries would have dropped out and
every rider's debt read too low, with no error. The shift-sales reads had the
same limit (183 orders in Ixlas's biggest shift). All of them now page through
`readAll` (`lib/read-all`), and the balance is one rule, `courierBalances`,
checked equal to the database's `courier_outstanding` for Ixlas's couriers.
The shift's Nağd / Kart, summed in three places, became `lib/shift-sales`; all
47 closed Ixlas shifts match what they saved.

**Has this been run on "restoran testing" first?**
Production only when the owner says so, each time.

**Does a trigger hide its own errors?**
`apply_stock_on_payment` swallowed exceptions, so damage arrived with nothing in
any log. Code review, 2026-10-08: it still lets the payment through, but now
raises a warning ("stock not applied"). Catching is fine; catching silently is
not. And a log nobody reads is still silent: the same day the order got
`stock_error`, shown in Anbar with a retry. Who will see this failure, and what
can they do about it?

**Can a save that lost its reply be pressed again?**
Not only the till retries: an owner presses Save again too. Code review,
2026-10-08: a stock receipt, write-off or transfer was recorded twice; each
screen now sends one id, and the database keeps the first.

**Who can call this without logging in, and what does it give them?**
The public anon key is in every browser; treat it as anyone. It gets only what
the QR menu needs. Every new table, column or function is closed to it (RLS on,
`revoke execute ... from public, anon`); a till goes through a server route
that checks its link. Four holes on 2026-10-08 were each one of these forgotten.
A company id is not a secret — it sits in links and pages. Code review,
2026-10-08: the /api/public-* reads checked the till link only when one was
sent, so the id alone gave out orders, phone numbers and staff
(`READS_NEED_TOKEN`). A safety switch left off is no safety. The same day: the
link itself, `companies.seller_token`, was readable by anyone through the
public key, because the table is open for the slug lookup. A secret must not
sit in a column the browser can read. And a check that runs only "if someone is
signed in" lets the public key straight past it: `add_courier_payment` and
`cancel_courier_order` worked on any restaurant for anon. The QR menu inserted
orders with the public key, so anyone could post a paid order at any price
into any restaurant; a guest now sends only what they picked, and the server
sets the price and the status (`/api/guest-order`). Signed-in is not trusted
either: `staff.pin_hash` was readable by every employee, and a four-digit
PIN's hash is guessed in seconds. Storage is a table too: the photo bucket let
anyone upload, replace or delete every restaurant's photos and logos. Files go
under their company's folder, and the policies check that folder.
Finding these one at a time kept missing some, so they were closed all at once
(`20261009_close_anon_doors.sql`): anon keeps reading companies and three QR
menu functions. Is what you open on the list, with a reason? Run
`supabase/checks/anon_reach.sql`; empty is the only good answer.

**When a door closes to anon, who was still walking through it?**
Closing access breaks every caller that had none of its own, not only the
attackers. Before closing, search the code for each table or function being
closed and try each screen without an account: browser link till, exe, QR menu.
Parviz, 2026-10-17: the website till opened by a terminal link still inserted
new orders with the public key; the morning `close_anon_doors` reached
production every new order failed with "İcazə xətası". The exe and a signed-in
browser worked, so testing never saw it.

**Is every query and every queued write scoped to one company?**
A till moved to another restaurant must not send the first one's orders.
Live listeners too: usage review, 2026-10-14: the till and admin heard every
restaurant's changes, so one sale anywhere was work for every open screen. Use
`lib/company-changes`; it also keeps deletes, which a filter would drop.

**If ten changes arrive at once, does the screen download ten times?**
One sale is several realtime changes (order, dishes, payment). Gather them
(`lib/coalesce`) and refresh once. Production logs, 2026-10-07: admin, the
browser till and the kitchen screen re-downloaded 200 orders on every change;
it was most of the egress, and the reads, with no company filter, timed out.
Usage review, 2026-10-14: the same for menu and table edits, which downloaded
everything per edit. Does the refresh read only the part that changed
(`lib/data-refresh`)?

**Can the public key read or change this table? And does anything that needs
it run as the caller?**
Code review, 2026-10-08: `company_order_counters` had no row level security,
so anyone could reset order numbers; locking it alone broke numbering, because
the trigger ran as the person inserting the order. Lock the table and make the
trigger `security definer` together.

**Could this break when two tills work offline at once?**
Order numbers are guessed on the device while offline, so two tills can pick
the same number. Test Restoran, №3436, 2026-09-19: the taken number refused the
sale; now the server renumbers it (`app/api/add-order`, tested 2026-10-08).
A renumbered order no longer matches its paper, so the exes also tell each
other their highest number over the Wi-Fi (`electron/till-peers`). Does a
number the till picks on its own have a way to hear what the other tills used?

**When a screen hides a field for one kind of item, does the database still
refuse it?**
Hiding the field only stops new mistakes; data saved before, or saved while the
item was another kind, stays. Test Restoran, 2026-10-14: the recipe box shows
only for Yemək, but Ayran 200ml (Məhsul) had kept 10 × Cappy since July, so it
never appeared in Anbar (`20261022_product_takes_itself.sql`).

**When a change sets something up by itself, does changing it back take that
down?**
Code that only runs "when it is X" never runs when it stops being X. Natiq,
Test Restoran, 2026-10-16: Dolma made a Məhsul got its own row in Anbar; turned
back into a Yemək, the row stayed in Qalıqlar. Now the row goes when it is
empty, the owner is asked when it has stock, and a Məhsul again takes back its
own row (`20261026_product_stops_being_product.sql`). Does the way back leave
anything behind, and is anything with stock in it removed without asking?

**Does every shape of a sale reach the stock: alone and inside a set, with
sizes and without, Məhsul and Yemək?**
Each shape is its own path through `order_stock_lines`; one that matches no
line takes nothing and says nothing. Owner question, 2026-10-17: a set could
only name "Fanta", not "Fanta 0.5L", so a product with sizes inside a set took
no stock; and a Yemək with sizes (Plov qulyaj) took nothing even sold alone,
because its one recipe is saved with no size (`20261028_set_variants.sql`).

## 5. Screens

**Does anything open inside a box that cuts off what sticks out?**
Kamran, Test Restoran, 2026-11-02: the order list was put in a white card with
rounded corners, which needs `overflow: hidden`. The "⋯" menu on each row was
drawn inside it (`absolute`), so it opened and was cut off at the card's edge;
the last row's menu could not be reached at all. The menu is now `fixed` to the
window, placed from the button's position, and opens upward when there is no
room below (`components/seller/OrderRow.tsx`). A box that hides overflow, or
scrolls, is a box nothing inside may open out of.

**Did you see the change on the screen, or only in the code?**
Kamran, Test Restoran, 2026-11-02: a new background colour was added as a
Tailwind theme name (`bg-canvas`). Type check and tests passed, but the class
never reached the compiled CSS and the page stayed white; the owner found it
from a screenshot. Written as a plain value (`bg-[#…]`) it worked. Tests prove
code, not pixels: open the page and look before calling a screen change done.

**Is the same look kept in two places that can drift apart?**
Kamran, Test Restoran, 2026-11-02: the till and admin each had a
`STATUS_COLORS`, and both coloured "gözləyir" with the brand. On a dark brand
it turned the same grey-black as everything else. One fixed set now lives in
`components/seller/order-format.ts`, used by both, and the admin floor-plan
dots read the same set.

**Does a style with no value of its own fall back to something sensible?**
Kamran, Test Restoran, 2026-11-02: Tailwind 4 draws a `border-b` with no colour
in the text colour, where Tailwind 3 used light grey; every such line on the
order list came out black. A base rule in `app/globals.css` puts the grey back
everywhere.

**Does the exe need anything on the PC that a fresh Windows does not have?**
Xan İzqara 2, 2026-11-19: on an ex-Clopos till, clicking USB showed no driver
prompt and the kitchen ticket stayed "USB printer not connected".
printer-driver.log said "load failed: The specified module could not be found"
for winusb\Generator.node: winusb-driver-generator's binding.gyp builds it with
/MD, so it needs VCRUNTIME140.dll, and that PC had no Visual C++. Installing
vc_redist.x64 fixed the till; build-winusb now switches it to /MT and fails the
build if the .node still imports the Visual C++ DLLs.

**When a shared part changes how it is drawn, does every paper or screen that
uses it still draw whole?**
Kamran, test, 2026-11-22: the new Montserrat paper (lib/paper.ts) draws a
paper the new way as soon as one of its lines carries a `style`, and skips
every line without one. The receipt's item columns (shopItemLines) got styles;
the Qaytarma slip used the same columns but its own lines had none, so it would
have printed only the items. Caught while writing the checklist, before any
till had it. Every line of the slip now has a style, and a test checks that no
paper mixes the two.

**Who reads this text: staff or the guest? Does it reach only them?**
Natiq, 2026-11-22: the seller's Şərh rides in order_items.modifiers with the
size and options, and the receipt printed modifiers whole, so "Şərh: az duzlu"
reached the customer receipt and HESAB bill (it always had, in the old paper
too). orderShopRows now keeps only the options (splitItemNote) and prints the
lines that then match as one; the kitchen ticket and the screens keep the note.

**Does every part of a build talk to the same server: the site it syncs with and
the database it listens on?**
Natiq, Test Restoran PR, 2026-11-23: on the test exe and APK, new orders showed
on screen and printed 1-3 minutes late (main was instant). Two causes. First,
the "restoran testing" project's Realtime had stopped making the day partitions
of realtime.messages after 21 Nov, so every till signal failed silently;
restarting the project and connecting one listener brought it back. Second, and
still after that: the exe and APK are exported with NEXT_PUBLIC_SUPABASE_URL
from one GitHub secret (production), while the url input only points the sync
at the preview site. The till saved to testing and listened for signals on
production, so it only noticed new orders on its 3-minute safety timer. Chrome
on the preview site was fast. scripts/pick-database.mjs now picks testing for
any non-production site, in both workflows.

**Has the paper been read off a real printer, not only off a screen image?**
Natiq, Test Restoran PR, 2026-11-23: a photo of real kitchen tickets on the new
Montserrat paper. Set parts and notes were 23-dot type at weight 700, and the
thermal head fattens strokes, so the letters ran together. Dishes are now 37 at
600, parts and notes 30 at 500, and only the word ŞƏRH: and the lead mark stay
heavy (lib/paper.ts noteSegments).

**Does a rule that fires on a change look at what the thing was before, or only
at what it became?**
Natiq, Test Restoran PR, 2026-11-23: deleting an order from admin printed LƏĞV
in the kitchen whenever it had had a kitchen ticket, also for paid orders and
orders of earlier days. The trigger on orders asked only that the order had
become 'silinib'. Tills skip slips over an hour old, but the slip was made at
the delete, so its age never stopped it. Deleting a paid order now queues
nothing (20261117_no_cancel_slip_for_closed_orders.sql); deleting an open one
still does.

**Does the exe hold this data itself? If not, does the request go out through the
machine (`siteGet`, `tillPost`), not a page fetch that never leaves it?**
Natiq, Test Restoran PR, 2026-11-24: on the test exe (a till opened by its link)
Qaytarma said "Qəbz №100185 tapılmadı" for a paid sale. The lookup used
tillFetch, which answers from the till's own database and otherwise fetches a
relative path; the exe's page is served from app://till, so the request never
left the machine. Saving a return, Tarixçə's returns and low stock had the same
fault. A browser link worked, and every test called the route directly, so
nothing saw it. The failed read was also shown as "no such receipt".

**When money or goods go back, does it come to exactly what came in: after a
discount, in parts, and when the sale is deleted later?**
Review of Qaytarma, 2026-11-24, before any real shop had it. Unit prices were
rounded and then multiplied (3 × 1.00 less 1.00 gave back 2.01), a product sold
at two prices went back at the dearer one, and a "Kuryer yığacaq" sale could be
refunded before the rider brought its money. Deleting a returned sale voided its
whole stock on top of the return. Sizes selling by the dish's recipe and set
parts with a size were not put back, since record_return had its own copy of the
sale's stock rule. Kassa, most of Statistika and Tarixçə's Məhsullar left the
returns in (20261118_return_money.sql, lib/returns, lib/statistics).

**When several devices can take the same job, does only one that can do it take
it?**
Natiq, Test Restoran PR, 2026-11-23: LƏĞV slips on testing came out 1-3 minutes
late. First blamed on an old exe listening to production; the logs showed a new
exe, and a Redmi 6 with the Android app open on the same restaurant. Both heard
the signal, both asked for the slip, and the late ones carried failed attempts
(1, 1, 2, and 4 on a new order's) while the one on time had none. The sexes were
set to "USB", which only the PC could print, and a failed slip is tried again
only at the next signal or the 3-minute timer. The log does not name the device
that failed. claimed_at is rewritten by every retry, so it looked like a slow
first claim: read attempts too. An app with no printer of its own now leaves
those slips alone, as the browser till already did.

**Does the code treat what happens to be on the screen as what the person asked for?**
Review, 2026-11-24, found while writing the day's checklist (no real shop had
it). A barcode the menu does not have, scanned with the cursor outside the
search box, was checked against `filtered`: with nothing typed that is the open
category. Several products there: no message at all. Exactly one: it went into
the cart. An older search text left in the box did the same. Now the list counts
only when the code is the text typed in the box (lib/barcode searchedFor).

**Is it safe if this runs twice?**
Review, 2026-11-24 (no real shop had it): a return kept its id only while
Qaytarma stayed open. The answer lost, the cashier left and started again: a new
id, and the same money went out twice. An unanswered return is now kept on the
machine until the server says whether it was saved (lib/pending-return).

**Does every way money moves show up in the shift and day totals?**
Review, 2026-11-24: admin could change or delete a cash return's line in Kassa
alone, and the drawer no longer matched Tarixçə and Anbar. The database keeps it
(20261119_return_kassa_line.sql).

**When goods go back, is it exactly what came in, also after a restore?**
Customer, 2026-11-27 (shop and restaurant mode): 274 qazlı su, sold 4 → 270,
deleted → 274, restored → 270, deleted → 278, then 286. A restore takes stock
again with a new 'sale' line; a delete gave back the sum of every 'sale' line
and ignored the 'sale_void' lines earlier deletes had written. Now a delete
gives back only what the order still holds (20261120_sale_void_once.sql).

**When the till hears "something changed", does it fetch every kind of change
(new, edited, closed), or only new things?**
Natiq, Test Restoran, 2026-11-27: an open order deleted in admin printed its
LƏĞV slip in the kitchen at once, but stayed on the exe's order screen about
five minutes. Both heard the database's signal straight away; the print loop
fetched its jobs, but on "orders" the exe only asked for orders it had never
seen (pullNewOrders), so an order it already held kept its old status until the
five-minute sweep. The same request now also asks which of its open orders were
closed (closedIds on /api/public-orders) and closes them here, except orders
with writes not yet sent. No extra request.

**When something fails, is the person told within seconds, on every kind of
till (logged in, link only, exe, phone)?**
Natiq, 2026-12-01: he switched the kitchen printer off and sent two or three
orders; the red "Sexə çıxmadı — printer cavab vermir" never appeared, on LAN or
USB. Three things stacked up. The till's own print failed after 1.5 s and said
nothing, handing the ticket to the queue. The queue marked it "failed" only after
five tries, a minute or more. And the seller page looked for failed tickets only
when the order list changed, and only under a login, so a till opened with just
its terminal link never looked at all. Now one failed try counts
(lib/print-failed.ts), the till's own failed print marks the order at once
(printKitchenNow onMissed), the page asks every 8 s, and a link-only till asks
through /api/print-failures (and requeues through /api/retry-print-jobs). A sex
with no printer IP is never tried, so it never warns.

## Kitabçı, 2026-12-01: the exe broke an office printer

A bookshop that also prints for students installed the exe. One of their two
printers stopped printing from Windows. The exe offered to swap the driver of
every USB printer to WinUSB, except a list of office brands (HP, Canon, Brother…).
Epson, Pantum, Lexmark, Konica, OKI and Sharp were not on that list, so after
"Bəli" Windows lost the printer. Now only printers on receipt-printer chips
(Xprinter and POS-58/80 clones) and Epson's TM interface are swapped
(lib/usb-receipt-printer.ts). Printers already on WinUSB can still be opened, so
tills already printing keep working. To fix a broken one: Device Manager →
uninstall the device with "delete the driver", replug, reinstall its driver.


## Xan İzqara 2, 2026-12-06: shift Məxaric missing from Maliyyə's expenses

A shift spent 260 ₼ from the drawer (Məxaric) and the owner typed 26 ₼ of
expenses in Maliyyə. Maliyyə's Xərc said 26 ₼. The shift's cash line was
counted minus opening, which already had the 260 taken off, so the money
was right but no expense total showed it. Now, when a shift closes, its Məxaric
(not inkassasiya, not Qaytarma) is one expense line "Növbə · məxaric", and the
cash line adds it back, so the account still drops once (lib/finance.ts
shiftEntries). Typed Maliyyə lines can now be corrected as well as deleted
(20261122_finance_edit.sql writes each change on the line), and Statistika
shows Xərc from the same sum (expenseBetween).


## Customers, 2026-12-12: desktop icon gone after an update

A few times the Possiblle POS icon disappeared from a customer's desktop after
the exe updated itself. The installer (electron-builder NSIS) removes the old
version and installs the new one; during an update it never creates a desktop
shortcut, it only tries to keep the old one. If the update stops halfway (PC
switched off, antivirus holding a file, the till slow to close), the shortcut
is lost and nothing makes it again. Now, on the first start after an update,
the app puts the shortcut back if it is missing (electron/desktop-shortcut.ts,
called from electron/updater.ts). An existing shortcut is never overwritten,
because it may carry --url= / --api= for that machine. Side effect: a shortcut
deleted on purpose comes back after the next update.


## 2026-12-12, superadmin: 1 ay counted from today

The superadmin's 1 ay / 3 ay / 6 ay / 1 il buttons added the months to today
whenever the saved end date had already passed. A restaurant that ended on the
5th and paid on the 10th got until the 10th of next month. Now the months are
always added to the old end date (lib/subscription.ts extendExpiry); only a
company with no end date counts from today. A restaurant back after a long
stop gets its date typed by hand with "+". The same fix stops 31 Jan + 1 ay
becoming 3 March.

## 2026-12-15 · İXLAS CAFE copy · Statistika "yüklənmədi" on 6 months

İXLAS CAFE was copied fresh into testing (10,265 orders, 16,766 lines). 6 ay in
Statistika showed "Statistika yüklənmədi"; the database log said "canceling
statement due to statement timeout" (8 s for logged-in users). stats_report
itself took 0.4 s, but as the owner 5.2 s: the row rules on orders and
order_items called get_my_company_id() and is_superadmin() for every row.
Migration 20261126 wraps them in "(select ...)" so they run once per read:
0.8 s. Same rules, same people allowed.

## Natiq, Test Restoran PR, 2026-12-16: Çipura's "Çəki ilə satılır" would not stay

Natiq added Çipura, then opened Düzəlt and ticked "Çəki ilə satılır". The save
said done, but the tick was gone; it stuck only after a few tries. A dish just
added went into the menu list with no byWeight at all (undefined = "not read"),
so the next save of the edit form sent its row in a batch without the
by_weight column, and the database kept false. The database log showed those
saves going out without the column. newMenuItem now gives a new dish
byWeight: false (and ingredients: null) when the page has read those columns,
so the edit is sent with them.

## Orman Fish, 2026-12-19: hard to go down the menu and choose a meal

Qazan Yeməkləri has 73 dishes. The menu was meant to scroll inside its own box,
but the page only had a minimum height, so the whole page grew and scrolled:
search, categories, cart and "Sifariş ver" went off the top. Cards were three in
a row with a big empty picture box. The menu view is now exactly as tall as the
screen and only the meals scroll; "Menyu ölçüsü" (Kiçik / Orta / Böyük) is kept
on the device. Cards in one size are all the same height: Kiçik has a small
photo beside the name, and a missing photo is its first letter. On the way, the fixed
height squashed the cards and cut their prices until the rows got auto-rows-max,
and pull-to-refresh had to learn to ignore a list that is already scrolled.

## Production check, 2026-12-25: anyone could list our customers

Kamran asked if the public code was a risk, so production was checked with the
public key's rights. Orders, money and staff were closed, but companies was not:
the QR menu looks a restaurant up by its slug, so the rule showed every active
restaurant to everyone. 20261008_hide_seller_token.sql had hidden the till link
and granted all the other columns, so the owner's name, phone, address and end
date went out too, and anon_reach.sql called reading companies allowed without
looking at the columns. Sign-up is open, so any login read the same. Migration
20261129 takes those columns from the public key, and a login now sees only its
own restaurant and the məkans of its group. The QR menu reads with a client that
never carries a login (lib/guest-company.ts), so a waiter signed in elsewhere
can still open it.
