const CONFIG = {
  PROXY_URL: 'https://nyc-247-checkin-proxy.footyleague.workers.dev',

  FIELDS: [
    'Chelsea Waterside Park',
    'Astoria Park',
    'Sound View Park',
    'Calvert Vaux Park',
    'Staten Island',
  ],

  FIELD_ABBREVIATIONS: {
    'Chelsea Waterside Park': 'CWP',
    'Astoria Park': 'AST',
    'Sound View Park': 'SVP',
    'Calvert Vaux Park': 'CVP',
    'Staten Island': 'SI',
  },

  SHIFTS: ['10pm – 3am', '3am – 7am'],

  // Auto-suggest logic (hour is 0-23 in ET):
  //   >= 22 or < 3  → '10pm – 3am'
  //   >= 3 and < 7  → '3am – 7am'
  //   otherwise     → no pre-selection
  SHIFT_BOUNDARY_HOUR: 3,

  // Set to false to hide the Wristband Issued checkbox everywhere.
  // Attendance records will write wristbandIssued: false when disabled.
  // Flip back to true and push to GitHub if wristbands are reintroduced.
  WRISTBANDS_ENABLED: true,

  SEARCH_DEBOUNCE_MS: 300,
  SUCCESS_DISPLAY_MS: 2000,

  // NOTE: This waiver text is a placeholder.
  // The final legal text must be confirmed with Footy League's lawyer before launch.
  // Update this single string and push to GitHub — no other changes needed.
  WAIVER_TEXT: `By participating in NYC 24/7 Fields open play, you acknowledge and agree that:

1. You are 18 years of age or older.
2. Participation in soccer and related activities involves inherent risks including but not limited to physical injury.
3. You voluntarily assume all risks associated with participation.
4. You release and discharge The Footy League, the City of New York, NYCFC, and their respective officers, employees, agents, and representatives from any and all claims, demands, or causes of action arising from your participation.
5. You agree to abide by all posted rules and the instructions of on-site staff.

This waiver applies to all participation at any NYC 24/7 Fields location for the duration of the program.`,
};
