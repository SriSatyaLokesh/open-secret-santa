// PROTOTYPE — throwaway. In-memory sample data shared by every screen. Names are examples, not real people.
window.SAMPLE = {
  me: { id: 'u1', name: 'Satya', email: 'satya@example.com' },
  group: {
    id: 'g1', name: 'Payments Pod', code: 'K7MPQ2', role: 'admin',
    budgetMin: 500, budgetMax: 1000, houseRules: 'No mugs, no candles. Something you would want yourself.',
    exchangeDate: '2026-12-24', revealAt: '2026-12-24T09:00:00+05:30', timezone: 'Asia/Kolkata',
    gameOn: true, drawState: 'locked', memberCount: 12, participants: 11,
  },
  members: [
    { id: 'u1', name: 'Satya' }, { id: 'u2', name: 'Ananya' }, { id: 'u3', name: 'Rohit' },
    { id: 'u4', name: 'Meera' }, { id: 'u5', name: 'Kabir' }, { id: 'u6', name: 'Divya' },
    { id: 'u7', name: 'Arjun' }, { id: 'u8', name: 'Neha' }, { id: 'u9', name: 'Vikram' },
    { id: 'u10', name: 'Priya' }, { id: 'u11', name: 'Farhan' }, { id: 'u12', name: 'Lakshmi' },
  ],
  projects: ['Payments revamp', 'UPI autopay', 'Merchant onboarding', 'Fraud rules'],
  myProjects: ['Payments revamp', 'UPI autopay'],
  myCard: {
    about: 'Chai, no sugar. Reading on the metro. Size M tees.',
    allergies: 'Peanuts',
    pleaseNo: 'Mugs, scented candles',
    address: '4th floor, Prestige Tech Park, Bengaluru 560103',
  },
  myWishlist: [
    { id: 'w1', title: 'Paperback: Tomorrow, and Tomorrow, and Tomorrow', price: 450, link: 'https://example.com/book' },
    { id: 'w2', title: 'Desk plant in a small ceramic pot', price: 600 },
    { id: 'w3', title: 'Filter coffee decoction set', price: 900 },
  ],
  giftee: {
    id: 'u4', name: 'Meera',
    about: 'Plays badminton on Sundays. Collects bookmarks. Loves anything with elephants.',
    allergies: 'Dairy',
    pleaseNo: 'Chocolates, perfume',
    address: 'Flat 302, Lake View Apartments, HSR Layout, Bengaluru 560102',
    wishlist: [
      { id: 'g1', title: 'Yonex feather shuttlecocks (tube of 6)', price: 850, claimedByMe: true },
      { id: 'g2', title: 'Brass elephant bookmark', price: 350 },
      { id: 'g3', title: 'Block-print tote bag', price: 700 },
    ],
  },
  gift: { state: 'not_sent', hintOnSend: null, overdue: false },
  thread: {
    mineLeft: 7, guessesLeft: 2, guessCap: 4,
    messages: [
      { from: 'them', kind: 'hint', body: 'I drink my chai with no sugar.' },
      { from: 'me', kind: 'question', body: 'Were you on the payments revamp?' },
      { from: 'them', kind: 'answer', body: 'Maybe. I sat near you in March.' },
      { from: 'me', kind: 'guess', guess: { name: 'Ananya', correct: false } },
      { from: 'them', kind: 'hint', body: 'I bring samosas every Friday.' },
    ],
  },
  board: { joined: 12, sittingOut: 1, opened: 9, sent: 5, received: 3, confirmed: 2, overdue: 1,
    notOpened: ['Kabir', 'Neha'], needsBackup: ['Lakshmi'], reports: [{ body: 'You will never guess, loser.', createdAt: '2026-12-18' }] },
  reveal: { santa: 'Rohit', detectives: [{ name: 'Priya', guesses: 1 }, { name: 'Satya', guesses: 3 }], hidden: [{ name: 'Vikram' }, { name: 'Neha' }] },
  myGroups: [
    { id: 'g1', name: 'Payments Pod', role: 'admin', drawState: 'locked', exchangeDate: '2026-12-24' },
    { id: 'g2', name: 'Family Secret Santa', role: 'member', drawState: 'open', exchangeDate: '2026-12-25' },
  ],
};
