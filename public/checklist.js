// The whole checklist lives in this file. Edit it to fit your building.
// Both the page and the server read it, so there is nothing else to keep in sync.
//
// IDS MATTER. The dates organizers see are stored against each area and item id.
// Rewording text is always safe. Changing an id makes its history start over.
// Ids must be unique, using lowercase letters, numbers and hyphens.
//
// Area fields:
//   section    which part of the building it's in (an id from SECTIONS)
//   priority   1 or 2 shows a star and counts the area toward the weekly goal.
//              Every 1 is suggested before any 2.
//              Areas without it are "When we can", and take turns by date.
//   kids       true lists it under the "Young kids" filter and suggestions
//   group      optional. Areas that share one (an id from GROUPS) fold into a
//              single line under "Good places to start"
//   crew       suggested number of people, as text
//   key        true says a key is needed
//   equipment, note   optional text
//   items      [id, text] pairs that count toward finishing the area. Add a job
//              id from JOBS as a third value to also list it under "By job".
//   optional   extra groups that do not count, such as "Check if needed"
// Wrap words in **double asterisks** to make them bold.

export const SITE = {
  title: "Meetinghouse Cleaning",
  // The list starts fresh by itself at midnight after this day, where the building is.
  cleaningDay: "Saturday",
  timeZone: "America/New_York",
  codeHint: "Ask whoever organizes the cleaning. You'll only need it once on this phone.",
  // "How this works" on the start screen, then on the main one. Both end with supplies.
  start: [
    "**Pick what to clean.** You're welcome to join someone who's already on it.",
    "**Check off tasks** as you finish them. You'll see just the ones you picked.",
    "**Help with what's left.** When you're done, we'll suggest what to do next.",
  ],
  tips: [
    "**Check tasks off** as you finish them. Everyone sees it within a few seconds.",
    "**Finished?** **Mine** suggests what to do next, starting with the most important areas.",
    "**Got a vacuum in hand?** Switch to **By job** to find everything it can do, one part of the building at a time.",
    "**Small crew?** Areas marked ★ are most important and need doing every week. The rest are for when we can.",
    "**Young kids?** Try the chapel and overflow, entryways, or trash collection.",
  ],
  supplies:
    "**Equipment closets** are at both ends of the stage. The **wet closet** has mops, a faucet and drain, and spray cleaners. The **dry closet** has vacuums, brooms, towels and cloths, cleaners, brushes, and refill supplies.",
};

// Jobs that people carry from area to area with the same tool. The task stays in
// its area and also appears under "By job", where someone can sign on to that job
// for one part of the building at a time.
//   button   what the sign-on button says
//   doing    completes "Jo is ..."
export const JOBS = [
  { id: "vacuum", icon: "🧹", name: "Vacuuming", button: "I'll vacuum here", doing: "vacuuming here",
    note: "There are usually two or three small vacuums working, plus one large one." },
  { id: "glass", icon: "🪟", name: "Glass", button: "I'll clean this glass", doing: "cleaning glass here",
    note: "Equipment: glass cleaner, paper towels" },
  { id: "handles", icon: "🚪", name: "Door handles", button: "I'll wipe these", doing: "wiping door handles here",
    note: "Equipment: general-purpose cleaner, cloth" },
  { id: "boards", icon: "🧽", name: "Chalk/whiteboards, dusting, & walls", button: "I'll do these", doing: "doing boards, dusting, and walls here",
    note: "Equipment: damp cloth, duster or towel" },
];

export const GROUPS = [
  { id: "restrooms", icon: "🚻", name: "Clean a restroom" },
];

// Parts of the building, front to back. Areas appear under these headings.
// A section with `jobs` isn't one place: its areas are jobs done all over the
// building. They're offered with the other jobs, under that name, and not by location.
export const SECTIONS = [
  { id: "main-entrance", icon: "⛪", name: "Main entrance and chapel" },
  { id: "main-hall", icon: "🏛️", name: "Main hall" },
  { id: "side-hall", icon: "🌞", name: "Side hall" },
  { id: "rear-hall", icon: "📚", name: "Rear hall" },
  { id: "gym-offices", icon: "🏀", name: "Gym & offices" },
  { id: "whole-building", icon: "🗑️", name: "Whole building", jobs: "Water fountains, trash, & restocking" },
  { id: "grounds", icon: "🌿", name: "Outside" },
];

export const AREAS = [
  {
    id: "main-entry", section: "main-entrance", icon: "👟", name: "Main entryway & foyer", priority: 1, kids: true, crew: "1–2",
    equipment: "glass cleaner, paper towels, vacuum, broom/dustpan",
    items: [
      ["main-entry-glass", "**Clean in- and outside** of entry door glass; focus on smudges and fingerprints", "glass"],
      ["main-entry-handles", "**Wipe down** door push plates/handles with a cloth and general-purpose cleaner", "handles"],
      ["main-entry-mats", "**Vacuum** carpet mats in entryway", "vacuum"],
      ["main-entry-sweep", "**Sweep** entryway tile floor"],
      ["main-entry-foyer", "**Vacuum** the foyer (including by the sacrament prep room)", "vacuum"],
    ],
  },
  {
    id: "chapel", section: "main-entrance", icon: "🛐", name: "Chapel and rostrum", priority: 1, kids: true, crew: "3–4",
    equipment: "vacuum, towel/cloth, cleaner",
    items: [
      ["chapel-vacuum", "**Vacuum** all carpeted areas, including aisles, under pews, and the rostrum", "vacuum"],
      ["chapel-pews", "**Spot clean pew seats,** hand-vacuuming as necessary"],
      ["chapel-hymnals", "**Straighten hymnals** so the front of the book is visible"],
      ["chapel-tissues", "**Check that the box of tissues** at the pulpit is at least half-full"],
      ["chapel-keys", "**Clean the piano and organ keys** (keys only), applying cleaner to a cloth first"],
      ["chapel-rostrum", "On the rostrum, **remove (or hide)** extra folding chairs and music stands so they don't show on Zoom"],
    ],
  },
  {
    id: "overflow", section: "main-entrance", icon: "📗", name: "Chapel overflow", priority: 1, kids: true, crew: "1–2",
    items: [
      ["overflow-vacuum", "**Vacuum** all carpeted areas", "vacuum"],
      ["overflow-chairs", "**Straighten** chairs"],
      ["overflow-books", "**Place hymnal + new hymn songbook** on every other chair in the overflow"],
    ],
  },
  {
    id: "main-classrooms", section: "main-hall", icon: "🧑‍🏫", name: "Main-side classrooms + corridor", crew: "1–2",
    equipment: "glass and general-purpose cleaner, towel/cloth, vacuum",
    items: [
      ["main-classrooms-vacuum", "**Vacuum** all carpeted rooms and main corridor", "vacuum"],
      ["main-classrooms-boards", "**Clean** dry erase whiteboards or chalkboards with a damp cloth", "boards"],
      ["main-classrooms-dust", "**Dust** picture frames, door frames, chair rails, and baseboards, as needed", "boards"],
      ["main-classrooms-windows", "**Clean interior** classroom windows, as needed", "glass"],
      ["main-classrooms-walls", "**Spot clean** painted walls, as needed", "boards"],
    ],
  },
  {
    id: "kitchen", section: "main-hall", icon: "🍕", name: "Kitchen", crew: "1–2",
    equipment: "general-purpose cleaner, hand soap refill, dustpan/broom",
    items: [
      ["kitchen-counters", "**Sanitize** countertops and sinks"],
      ["kitchen-appliances", "**Wipe down** appliances"],
      ["kitchen-sweep", "**Sweep** the floor"],
      ["kitchen-soap", "**Refill** hand soap"],
    ],
  },
  {
    id: "relief-society", section: "main-hall", icon: "🫴", name: "Relief Society room", priority: 1, crew: "1–2",
    equipment: "glass and general-purpose cleaner, towel/cloth, vacuum",
    items: [
      ["relief-society-stack", "**Stack chairs** so the floor is clear"],
      ["relief-society-vacuum", "**Vacuum** the room, once chairs are stacked", "vacuum"],
      ["relief-society-boards", "**Clean** dry erase whiteboard or chalkboards with a damp cloth", "boards"],
      ["relief-society-chairs", "After vacuuming, **set up rows of chairs** split into two sections (a path down the middle)"],
    ],
    optional: [{ label: "Check if needed", items: [
      ["relief-society-dust", "**Dust** picture frames, door frames, chair rails, and baseboards", "boards"],
      ["relief-society-windows", "**Clean interior** classroom windows", "glass"],
      ["relief-society-walls", "**Spot clean** painted walls", "boards"],
    ] }],
  },
  {
    id: "womens-large", section: "main-hall", group: "restrooms", icon: "🚺", name: "Women's restroom (large)", priority: 1, crew: "2–3",
    equipment: "glass and general-purpose cleaner, toilet brush, paper towels, disposable bags, dustpan/broom, mop",
    items: [
      ["womens-large-toilets", "**Clean toilets:** apply cleaner to the inside, scrub with a toilet brush, and wipe all exterior surfaces and seats"],
      ["womens-large-boxes", "**Empty period care boxes** in each stall and have ~5 disposable bags in box"],
      ["womens-large-sinks", "**Clean mirrors,** polish faucets, and scrub sinks/counter"],
      ["womens-large-changing", "**Sanitize** baby changing station"],
      ["womens-large-handles", "**Wipe down door push plates/handles** with a cloth and general-purpose cleaner", "handles"],
      ["womens-large-floor", "**Sweep** floor edges and corners, then **wet mop** using a general-purpose cleaner"],
    ],
  },
  {
    id: "mens-large", section: "main-hall", group: "restrooms", icon: "🚹", name: "Men's restroom (large)", priority: 2, crew: "2–3",
    equipment: "glass and general-purpose cleaner, toilet brush, paper towels, dustpan/broom, mop",
    items: [
      ["mens-large-toilets", "**Clean toilets & urinals:** apply cleaner to the inside, scrub with a toilet brush, and wipe all exterior surfaces and seats"],
      ["mens-large-sinks", "**Clean mirrors,** polish faucets, and scrub sinks/counter"],
      ["mens-large-changing", "**Sanitize** baby changing station"],
      ["mens-large-handles", "**Wipe down door push plates/handles** with a cloth and general-purpose cleaner", "handles"],
      ["mens-large-floor", "**Sweep** floor edges and corners, then **wet mop** using a general-purpose cleaner"],
    ],
  },
  {
    id: "side-entry", section: "side-hall", icon: "🌞", name: "Side entryway, foyer & corridor", kids: true, crew: "1–2",
    equipment: "glass and general-purpose cleaner, paper towels, vacuum, broom/dustpan",
    items: [
      ["side-entry-glass", "**Clean in- and outside** of entry door glass; focus on smudges and fingerprints", "glass"],
      ["side-entry-handles", "**Wipe down** door push plates/handles with a cloth and general-purpose cleaner", "handles"],
      ["side-entry-mats", "**Vacuum** carpet mats in entryway", "vacuum"],
      ["side-entry-sweep", "**Sweep** entryway tile floor"],
    ],
  },
  {
    id: "primary", section: "side-hall", icon: "🧒", name: "Primary room", priority: 1, crew: "1–2",
    equipment: "glass and general-purpose cleaner, towel/cloth, vacuum",
    items: [
      ["primary-stack", "**Stack chairs** so the floor is clear"],
      ["primary-vacuum", "**Vacuum** the room, once chairs are stacked", "vacuum"],
      ["primary-boards", "**Clean** dry erase whiteboard or chalkboards with a damp cloth", "boards"],
      ["primary-chairs", "After vacuuming, **set up 5 rows of chairs** split into two sections (a path down the middle). Only one row of small chairs is needed."],
    ],
    optional: [{ label: "Check if needed", items: [
      ["primary-dust", "**Dust** picture frames, door frames, chair rails, and baseboards", "boards"],
      ["primary-windows", "**Clean interior** classroom windows", "glass"],
      ["primary-walls", "**Spot clean** painted walls", "boards"],
    ] }],
  },
  {
    id: "rear-entry", section: "rear-hall", icon: "🤱", name: "Rear entryway & foyer", kids: true, crew: "1–2",
    equipment: "glass and general-purpose cleaner, paper towels, vacuum, broom/dustpan",
    items: [
      ["rear-entry-glass", "**Clean in- and outside** of entry door glass; focus on smudges and fingerprints", "glass"],
      ["rear-entry-handles", "**Wipe down** door push plates/handles with a cloth and general-purpose cleaner", "handles"],
      ["rear-entry-mats", "**Vacuum** carpet mats in entryway", "vacuum"],
      ["rear-entry-sweep", "**Sweep** entryway tile floor"],
      ["rear-entry-mothers-room", "**Clean the Mother's room:** wipe all surfaces, remove all trash"],
      ["rear-entry-mothers-vacuum", "**Vacuum** the Mother's room", "vacuum"],
      ["rear-entry-foyer", "**Vacuum** the foyer", "vacuum"],
    ],
  },
  {
    id: "rear-classrooms", section: "rear-hall", icon: "📚", name: "Rear-side classrooms & corridor", crew: "1–2",
    equipment: "glass and general-purpose cleaner, towel/cloth, vacuum",
    items: [
      ["rear-classrooms-vacuum", "**Vacuum** all carpeted classrooms and corridor (including the nursery and family history center)", "vacuum"],
      ["rear-classrooms-boards", "**Clean** dry erase whiteboards or chalkboards with a damp cloth", "boards"],
      ["rear-classrooms-dust", "**Dust** picture frames, door frames, chair rails, and baseboards, as needed", "boards"],
      ["rear-classrooms-windows", "**Clean interior** classroom windows, as needed", "glass"],
      ["rear-classrooms-walls", "**Spot clean** painted walls, as needed", "boards"],
    ],
  },
  {
    id: "womens-small", section: "rear-hall", group: "restrooms", icon: "🚺", name: "Women's restroom (small)", priority: 1, crew: "1–2",
    equipment: "glass and general-purpose cleaner, toilet brush, paper towels, disposable bags, dustpan/broom, mop",
    items: [
      ["womens-small-toilets", "**Clean toilets:** apply cleaner to the inside, scrub with a toilet brush, and wipe all exterior surfaces and seats"],
      ["womens-small-boxes", "**Empty period care boxes** in each stall and have ~5 disposable bags in box"],
      ["womens-small-sinks", "**Clean mirrors,** polish faucets, and scrub sink/counter"],
      ["womens-small-changing", "**Sanitize** baby changing station"],
      ["womens-small-handles", "**Wipe down door push plates/handles** with a cloth and general-purpose cleaner", "handles"],
      ["womens-small-floor", "**Sweep** floor edges and corners, then **wet mop** using a general-purpose cleaner"],
    ],
  },
  {
    id: "all-gender", section: "rear-hall", group: "restrooms", icon: "🚻", name: "All gender restroom (small)", priority: 1, crew: "1–2",
    equipment: "glass and general-purpose cleaner, toilet brush, paper towels, dustpan/broom, mop",
    items: [
      ["all-gender-toilets", "**Clean toilet & urinal:** apply cleaner to the inside, scrub with a toilet brush, and wipe all exterior surfaces and seats"],
      ["all-gender-sinks", "**Clean mirrors,** polish faucets, and scrub sink/counter"],
      ["all-gender-changing", "**Sanitize** baby changing station"],
      ["all-gender-handles", "**Wipe down door push plates/handles** with a cloth and general-purpose cleaner", "handles"],
      ["all-gender-floor", "**Sweep** floor edges and corners, then **wet mop** using a general-purpose cleaner"],
    ],
  },
  {
    id: "nursery-restroom", section: "rear-hall", group: "restrooms", icon: "👶", name: "Nursery restroom", priority: 2, crew: "1",
    equipment: "glass and general-purpose cleaner, toilet brush, paper towels, dustpan/broom, mop",
    items: [
      ["nursery-restroom-toilet", "**Clean toilet:** apply cleaner to the inside, scrub with a toilet brush, and wipe the exterior surface and seat"],
      ["nursery-restroom-sink", "**Clean mirror,** polish faucet, and scrub sink/counter"],
      ["nursery-restroom-handles", "**Wipe down door push plate/handle** with a cloth and general-purpose cleaner", "handles"],
      ["nursery-restroom-floor", "**Sweep** floor edges and corners, then **wet mop** using a general-purpose cleaner"],
    ],
  },
  {
    id: "gym", section: "gym-offices", icon: "🏀", name: "Cultural hall (gym) & stage", crew: "1–2",
    equipment: "general-purpose cleaner, paper towels, vacuum, large duster broom, broom/dustpan",
    note: "There is often a group of basketball players on Saturday morning, making the gym tasks harder to do.",
    items: [
      ["gym-handles", "**Wipe down** door push plates/handles with a cloth and general-purpose cleaner", "handles"],
      ["gym-stage", "**Tidy** the carpeted area on the stage, including the classrooms"],
      ["gym-stage-vacuum", "**Vacuum** the carpeted area on the stage and its classrooms, once tidied", "vacuum"],
      ["gym-spot-check", "**Spot-check** the gym floor for gunk"],
      ["gym-sweep", "**Sweep** the gym floor with the large duster broom"],
      ["gym-chairs", "**Put chairs** and tables away, and any extra chalk/white boards in gym"],
    ],
  },
  {
    id: "offices", section: "gym-offices", key: true, icon: "🌟", name: "Bishop, clerk, stake offices", crew: "1–2",
    equipment: "trash bags, general-purpose cleaner, paper towels, vacuum, broom/dustpan",
    items: [
      ["offices-vacuum", "**Vacuum** carpets", "vacuum"],
      ["offices-trash", "**Empty** trash and **refill** liner"],
      ["offices-bathroom", "**Clean bathroom** in stake president's office: toilet, vanity, refill soap/paper towels, sweep"],
    ],
  },
  {
    id: "fountains", section: "whole-building", icon: "💦", name: "Water fountains (all)",
    equipment: "general-purpose cleaner, paper towels",
    items: [
      ["fountains-chapel", "**Clean** the water fountains nearest to the chapel (spray general-purpose cleaner on a towel)"],
      ["fountains-rs", "**Clean** the water fountains near the Relief Society room"],
      ["fountains-north", "**Clean** the water fountains in the north-side corridor"],
    ],
  },
  {
    id: "trash", section: "whole-building", icon: "🗑️", name: "Trash collection", priority: 1, kids: true, crew: "1–2",
    equipment: "general-purpose cleaner, small/large trash liners",
    note: "The dumpster is on the west side of the building.",
    items: [
      ["trash-empty", "**Empty all wastebaskets** into a large collection bag. Don't forget the bathrooms, the chapel and sacrament prep room, and the bishop/clerk/stake offices (if unlocked)."],
      ["trash-wipe", "**If a wastebasket is dirty,** wipe it out with general-purpose cleaner"],
      ["trash-liners", "**Leave one extra bag** in the bottom of each basket and replace the liner"],
      ["trash-dumpster", "**Dispose of trash** in the dumpster"],
    ],
  },
  {
    id: "restock", section: "whole-building", icon: "🧻", name: "Restock restrooms (all)", priority: 1, crew: "1–2",
    equipment: "“key” to open paper towel holder; refills of toilet paper, paper towels, hand soap",
    items: [
      ["restock-refill", "**Refill** toilet paper, paper towels, and hand soap"],
    ],
  },
  {
    id: "grounds", section: "grounds", icon: "🌿", name: "Exterior & grounds", crew: "1–2",
    equipment: "trash bag, outdoor broom, snow shovels, ice melt",
    items: [
      ["grounds-trash", "**Pick up trash** on lawns, parking lot, and dumpster areas"],
      ["grounds-cobwebs", "**Sweep cobwebs** from outer doors and lights"],
    ],
    optional: [
      { label: "Non-snow season", items: [
        ["grounds-walkways", "**Sweep** walkways and **pull** weeds"],
        ["grounds-store-shovels", "**Put away** snow shovels and ice melt (west side HVAC room)"],
      ] },
      { label: "Snow season", items: [
        ["grounds-get-shovels", "**Get out** snow shovels and ice melt (west side HVAC room)"],
        ["grounds-shovel", "**Shovel** walkways and **spread** ice melt"],
      ] },
    ],
  },
];

// Sign-ons are stored by place: an area id, or "job/section" for a job.
export const jobPlace = (job, section) => `${job}/${section}`;

export const jobTasks = (job, section) =>
  AREAS.filter((a) => a.section === section).flatMap((area) => [
    ...area.items.map((item) => ({ area, item })),
    ...(area.optional ?? []).flatMap((g) => g.items.map((item) => ({ area, item, optional: g.label }))),
  ]).filter(({ item }) => item[2] === job);

export const allItems = (area) => [...area.items, ...(area.optional ?? []).flatMap((g) => g.items)];
