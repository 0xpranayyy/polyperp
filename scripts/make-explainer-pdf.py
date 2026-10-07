"""Generate the PerpsX explainer PDF."""
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, Table, TableStyle,
    KeepTogether,
)

OUT = "/Users/pranay/polyperp/docs/PerpsX-How-It-Works.pdf"

INK = colors.HexColor("#111114")
BODY = colors.HexColor("#33333A")
MUTED = colors.HexColor("#6B6B75")
RULE = colors.HexColor("#DCDCE2")
# Brand lime darkened so it stays legible on white.
ACCENT = colors.HexColor("#5E7A00")
PANEL = colors.HexColor("#F6F7F1")

ss = getSampleStyleSheet()


def style(name, **kw):
    base = dict(fontName="Helvetica", fontSize=10, leading=15, textColor=BODY,
                alignment=TA_LEFT, spaceAfter=0)
    base.update(kw)
    return ParagraphStyle(name, **base)


S = {
    "title": style("title", fontName="Helvetica-Bold", fontSize=30, leading=34,
                   textColor=INK, spaceAfter=6),
    "subtitle": style("subtitle", fontSize=13, leading=19, textColor=MUTED, spaceAfter=20),
    "h1": style("h1", fontName="Helvetica-Bold", fontSize=16, leading=21,
                textColor=INK, spaceBefore=20, spaceAfter=8),
    "h2": style("h2", fontName="Helvetica-Bold", fontSize=11.5, leading=16,
                textColor=INK, spaceBefore=12, spaceAfter=5),
    "body": style("body", spaceAfter=9),
    "bullet": style("bullet", leftIndent=12, bulletIndent=2, spaceAfter=5),
    "small": style("small", fontSize=9, leading=13, textColor=MUTED, spaceAfter=8),
    "eyebrow": style("eyebrow", fontName="Helvetica-Bold", fontSize=8, leading=12,
                     textColor=ACCENT, spaceAfter=4),
    "code": style("code", fontName="Courier", fontSize=9, leading=13, textColor=INK),
    "cell": style("cell", fontSize=9, leading=13),
    "cellb": style("cellb", fontName="Helvetica-Bold", fontSize=9, leading=13, textColor=INK),
}


def P(text, s="body"):
    return Paragraph(text, S[s])


def bullets(items):
    return [Paragraph(f"•&nbsp;&nbsp;{i}", S["bullet"]) for i in items]


def table(rows, widths, header=True):
    data = []
    for r_i, row in enumerate(rows):
        data.append([Paragraph(c, S["cellb"] if (header and r_i == 0) else S["cell"])
                     for c in row])
    t = Table(data, colWidths=widths, hAlign="LEFT")
    cmds = [
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 8),
        ("LINEBELOW", (0, 0), (-1, -2), 0.4, RULE),
        ("BOX", (0, 0), (-1, -1), 0.4, RULE),
    ]
    if header:
        cmds += [("BACKGROUND", (0, 0), (-1, 0), PANEL),
                 ("LINEBELOW", (0, 0), (-1, 0), 0.8, RULE)]
    t.setStyle(TableStyle(cmds))
    return t


def panel(title, body_text):
    inner = [Paragraph(title, S["cellb"]), Spacer(1, 3), Paragraph(body_text, S["cell"])]
    t = Table([[inner]], colWidths=[165 * mm], hAlign="LEFT")
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), PANEL),
        ("BOX", (0, 0), (-1, -1), 0.4, RULE),
        ("LEFTPADDING", (0, 0), (-1, -1), 10),
        ("RIGHTPADDING", (0, 0), (-1, -1), 10),
        ("TOPPADDING", (0, 0), (-1, -1), 9),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
    ]))
    return t


def footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 7.5)
    canvas.setFillColor(MUTED)
    canvas.drawString(22 * mm, 13 * mm, "PerpsX — How it works")
    canvas.drawRightString(188 * mm, 13 * mm, str(canvas.getPageNumber()))
    canvas.setStrokeColor(RULE)
    canvas.setLineWidth(0.4)
    canvas.line(22 * mm, 17 * mm, 188 * mm, 17 * mm)
    canvas.restoreState()


story = []

# ---------------------------------------------------------------- cover
story += [
    Spacer(1, 10 * mm),
    P("A TECHNICAL OVERVIEW", "eyebrow"),
    P("How PerpsX works", "title"),
    P("A non-custodial trading terminal for Polymarket's perpetual futures — "
      "what each part does, and how an order travels from a click to the exchange.", "subtitle"),
    panel("The one-paragraph version",
          "A user connects a wallet. PerpsX opens a trading session against that user's own "
          "Polymarket account and shows them live markets, an order book and their positions. "
          "When they trade, we build and sign the order and hand it to Polymarket, whose engine "
          "matches it. We never hold collateral and never match orders. If PerpsX disappeared "
          "tonight, every position would be intact and manageable on Polymarket tomorrow."),
    Spacer(1, 6 * mm),
]

# ---------------------------------------------------------------- boundary
story += [
    P("1. Where PerpsX stops and Polymarket starts", "h1"),
    P("This boundary explains nearly every design decision in the product, so it is worth "
      "being precise about.", "body"),
    table([
        ["PerpsX does", "Polymarket does"],
        ["Shows markets, charts and the order book", "Runs the central limit order book"],
        ["Calculates and displays risk before you trade", "Owns the margin engine and liquidation"],
        ["Builds, validates and signs orders", "Matches orders and settles fills"],
        ["Manages the trading session", "Issues session credentials"],
        ["Routes orders with our builder code", "Holds collateral and pays funding"],
    ], [82 * mm, 83 * mm]),
    Spacer(1, 4 * mm),
    P("We are an interface. That keeps users' funds out of our hands, and keeps us out of the "
      "heaviest regulatory categories — we are not a custodian and not an exchange.", "body"),
]

# ---------------------------------------------------------------- architecture
story += [
    P("2. The shape of the system", "h1"),
    P("Four layers, each with one job:", "body"),
    table([
        ["Layer", "What it is", "What it holds"],
        ["<b>User's wallet</b>", "MetaMask, or an embedded wallet created at sign-in",
         "The user's private keys"],
        ["<b>PerpsX terminal</b>", "A Next.js app running in the browser",
         "Nothing. No server-side user store exists"],
        ["<b>Polymarket Perps</b>", "The exchange: order book, margin, liquidation",
         "Positions, orders, collateral balances"],
        ["<b>Polygon</b>", "The settlement chain", "pUSD, the collateral token"],
    ], [38 * mm, 70 * mm, 57 * mm]),
    Spacer(1, 4 * mm),
    panel("Why there is no backend",
          "PerpsX has no database and no server-side record of any user. The browser talks to "
          "Polymarket directly. The only server code is four thin routes: two that sign builder "
          "attribution headers so a secret never reaches the browser, and two that report "
          "configuration status. This is why there is nothing to breach and nothing to reconcile."),
]

# ---------------------------------------------------------------- session
story += [
    P("3. Signing in, and whose account you trade", "h1"),
    P("This is the subtlest part of the system and the one most integrations get wrong.", "body"),
    P("A Polymarket user has two different addresses. The <b>signer</b> is the wallet that signs "
      "— their MetaMask address. The <b>account</b> is the Polymarket wallet that actually "
      "holds collateral and positions. They are not the same address, and trading against the "
      "wrong one shows the user an empty account.", "body"),
    P("What happens when you connect", "h2"),
]
story += bullets([
    "The wallet connects and PerpsX asks the SDK to resolve the user's Polymarket account.",
    "If the user already has a Polymarket account, that account is used — their real balance "
    "and positions appear.",
    "If they are new, their Polymarket deposit wallet does not exist on chain yet. Deploying one "
    "needs a relayer key we cannot safely attach, so the session falls back to the signer's own "
    "address, which needs no deployment and can be funded immediately.",
    "The user signs once. The resulting session lasts seven days, so individual orders need no "
    "further wallet prompts.",
    "The resolved account address is shown in the header, so a user can confirm which account "
    "they are about to fund before they fund it.",
])
story += [
    Spacer(1, 2 * mm),
    panel("Why session credentials are keyed to the account, not the signer",
          "One signer can control several Polymarket wallets. Storing credentials against the "
          "signer would hand one account's trading authority to another. They are keyed to the "
          "resolved account instead."),
]

# ---------------------------------------------------------------- market data
story += [
    P("4. How market data arrives", "h1"),
    table([
        ["Data", "How it arrives", "Refresh"],
        ["Instrument list (88 markets)", "REST, once at load", "On load"],
        ["Prices and 24h stats", "REST, then WebSocket", "Streaming"],
        ["Order book depth", "WebSocket subscription", "Streaming"],
        ["Trades and candles", "WebSocket subscription", "Streaming"],
        ["Positions, orders, balance", "REST on the authenticated session", "On change and poll"],
    ], [52 * mm, 66 * mm, 47 * mm]),
    Spacer(1, 3 * mm),
    P("Each market carries its own rules from the exchange — price and quantity precision, "
      "minimum and maximum order size, leverage tiers, funding interval. PerpsX reads these rather "
      "than assuming them, which matters because they differ per market: Bitcoin allows 50x, "
      "Solana 20x, and most single stocks 10x.", "body"),
]

# ---------------------------------------------------------------- order lifecycle
story += [
    P("5. What happens when you place an order", "h1"),
    P("Seven steps, of which the first five happen in the browser before anything is sent.", "body"),
    table([
        ["", "Step", "What it does"],
        ["1", "<b>You set it up</b>", "Side, type, size, leverage, margin mode"],
        ["2", "<b>Risk is shown</b>", "Notional, margin required and liquidation price update live"],
        ["3", "<b>Pre-flight checks</b>",
         "Minimum notional, maximum order size, leverage tier for your position size, "
         "resting order count, and whether the market is closing down"],
        ["4", "<b>Numbers are rounded</b>",
         "Price and size are fitted to the market's precision rules — conservatively, so "
         "rounding never makes an order more aggressive than you asked for"],
        ["5", "<b>Margin is checked</b>",
         "Against collateral free to back new orders, not against your withdrawable balance"],
        ["6", "<b>It is signed and sent</b>",
         "The session signs the order; Polymarket's engine receives it"],
        ["7", "<b>The result comes back</b>",
         "Filled, resting, partially filled or rejected — with a plain-English explanation"],
    ], [8 * mm, 36 * mm, 121 * mm]),
    Spacer(1, 3 * mm),
    panel("Why so much happens before sending",
          "Every check in steps 3 to 5 mirrors a rejection the exchange would issue anyway. Doing "
          "them in the browser turns a round-trip failure with a cryptic code into an inline "
          "message you can act on while you are still typing."),
]

# ---------------------------------------------------------------- margin
story += [
    P("6. Margin, leverage and liquidation", "h1"),
    P("Three numbers decide whether a position is safe.", "body"),
    table([
        ["Term", "What it means", "How it is found"],
        ["<b>Initial margin</b>", "Collateral needed to open the position",
         "Position value divided by your leverage"],
        ["<b>Maintenance margin</b>", "The floor; below it you are liquidated",
         "A per-market rate: half of one divided by that market's maximum leverage"],
        ["<b>Equity</b>", "What the account is really worth now",
         "Collateral, plus unrealised profit, minus fees and funding owed"],
    ], [34 * mm, 61 * mm, 70 * mm]),
    Spacer(1, 3 * mm),
    P("<b>Leverage tiers.</b> Larger positions must run at lower leverage. Bitcoin allows 50x on "
      "a small position, but past $250,000 the ceiling drops to 25x, and keeps stepping down. "
      "PerpsX checks this against your worst-case exposure — your position plus your resting "
      "orders on the heavier side — before submitting, rather than letting the exchange "
      "reject it.", "body"),
    panel("The maintenance margin rate is not a constant",
          "It is derived per market from that market's maximum leverage. A single hardcoded rate "
          "produces a liquidation price that is simply not the user's on most markets — and "
          "because the error looks conservative, nobody ever reports it."),
]

# ---------------------------------------------------------------- funding
story += [
    P("7. Funding", "h1"),
    P("Perpetual futures never expire, so funding is the mechanism that keeps their price "
      "anchored to the real asset. Every hour, a payment moves between longs and shorts.", "body"),
]
story += bullets([
    "When the perpetual trades above the index, longs pay shorts.",
    "When it trades below, shorts pay longs.",
    "Polymarket takes no cut — it is a direct transfer between traders.",
    "The window is one hour, which is unusually tight; most venues inherited eight hours.",
])
story += [
    Spacer(1, 2 * mm),
    P("PerpsX shows the current rate and a live countdown on every market, reading the interval "
      "from the market itself rather than assuming it.", "body"),
]

# ---------------------------------------------------------------- funding money
story += [
    P("8. Getting money in and out", "h1"),
    P("Collateral is pUSD on Polygon. A deposit moves pUSD from the user's Polymarket wallet into "
      "their Perps account; a withdrawal moves it back. Both are signed on-chain operations, and "
      "PerpsX never touches the funds.", "body"),
    panel("A deliberate decision about retries",
          "If a deposit or withdrawal times out, PerpsX does <b>not</b> retry it. A timeout does "
          "not prove the request failed — the exchange may have accepted it and then timed "
          "out replying. Retrying would sign a second, separate instruction, which could move the "
          "money twice. Instead the user is told the outcome is unknown and asked to check their "
          "balance. Ordinary reads still retry normally; only signed money movements do not."),
]

# ---------------------------------------------------------------- correctness
story += [
    P("9. The correctness layer", "h1"),
    P("A trading interface fails differently from most software. It does not crash — it shows "
      "a number that is quietly wrong. These rules are enforced in a separately tested module so "
      "that cannot happen silently.", "body"),
    table([
        ["Rule", "Why it exists"],
        ["Price and size are fitted to each market's precision",
         "Markets differ: Bitcoin quotes to one decimal, Solana to three"],
        ["Rounding direction depends on the side",
         "Buy limits round down, sell limits round up, sizes always down — so rounding never "
         "costs you more than you intended"],
        ["Leverage checked against worst-case exposure",
         "The exchange counts resting orders, not just the one being placed"],
        ["Order value checked against per-market caps",
         "Turns a server rejection into an inline message"],
        ["Unknown order states treated as finished",
         "An unrecognised state is more likely a new terminal one than a new live one; "
         "showing a dead order as resting is the worse mistake"],
    ], [63 * mm, 102 * mm]),
]

# ---------------------------------------------------------------- privacy
story += [
    P("10. Data, privacy and safety", "h1"),
]
story += bullets([
    "<b>No accounts, no database.</b> There is no server-side store of users or funds.",
    "<b>Everything is local.</b> Settings, session credentials and a capped activity log live in "
    "the browser, and can be cleared from Settings at any time.",
    "<b>No analytics.</b> No tracking, no advertising pixels, no product analytics of any kind.",
    "<b>Error reporting is opt-in</b> and off by default. When enabled, wallet addresses and "
    "secrets are stripped before anything is sent.",
    "<b>Policies are published:</b> terms, privacy, cookies and storage, risk disclosure, and "
    "fees — written from what the code actually does.",
])

# ---------------------------------------------------------------- stack
story += [
    P("11. What it is built with", "h1"),
    table([
        ["Part", "Choice"],
        ["Application", "Next.js 15, React 19, TypeScript"],
        ["Exchange integration", "Polymarket's official TypeScript client"],
        ["Chain access", "viem, on Polygon"],
        ["Sign-in", "Privy — wallet login, with embedded wallets for users without one"],
        ["Charts", "Lightweight Charts"],
        ["Shared logic", "A separate package holding the margin, precision and risk-tier rules, "
         "covered by unit tests"],
        ["Hosting", "Vercel"],
    ], [45 * mm, 120 * mm]),
]

# ---------------------------------------------------------------- honest
story += [
    P("12. What is not finished", "h1"),
    P("Stated plainly, because anyone evaluating this will find out anyway.", "body"),
    table([
        ["Item", "Status"],
        ["Builder attribution", "Built but not yet connected, so routed volume is not yet "
         "credited to us. This is the current priority."],
        ["Market-maker rewards dashboard", "Designed, not built. Polymarket distributes $75,000 "
         "a day by a published formula and no interface shows a maker their score."],
        ["Advanced execution", "TWAP, trailing stops and in-place order edits are deployed on the "
         "exchange but switched off. We intend to be ready when they open."],
        ["External audit", "Our correctness review is our own. A third-party audit has not "
         "been done."],
    ], [52 * mm, 113 * mm]),
    Spacer(1, 5 * mm),
    P("perpsxdex.xyz &nbsp;·&nbsp; perpsxdex@gmail.com", "small"),
    P("Trading perpetual futures carries risk of loss, including the whole of your collateral.",
      "small"),
]

doc = BaseDocTemplate(OUT, pagesize=A4,
                      leftMargin=22 * mm, rightMargin=22 * mm,
                      topMargin=20 * mm, bottomMargin=22 * mm,
                      title="PerpsX — How it works",
                      author="PerpsX", subject="Technical overview")
frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="main")
doc.addPageTemplates([PageTemplate(id="all", frames=[frame], onPage=footer)])
doc.build(story)
print("wrote", OUT)
