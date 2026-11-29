/* Synthetic community content for local testing. Every person, business and event here is
   made up; names are common Bangladeshi names combined at random. */

// [key, display name, lat, lng, weight (how many people live there)]
export const AREAS = [
  ['dhanmondi27', 'Dhanmondi 27, Dhaka', 23.7561, 90.3742, 24],
  ['dhanmondi8', 'Dhanmondi 8, Dhaka', 23.7396, 90.3769, 18],
  ['lalmatia', 'Lalmatia, Dhaka', 23.7545, 90.3665, 12],
  ['mohammadpur', 'Mohammadpur, Dhaka', 23.7576, 90.3598, 24],
  ['shyamoli', 'Shyamoli, Dhaka', 23.7710, 90.3650, 12],
  ['mirpur1', 'Mirpur 1, Dhaka', 23.7957, 90.3537, 18],
  ['mirpur2', 'Mirpur 2, Dhaka', 23.8050, 90.3630, 16],
  ['mirpur10', 'Mirpur 10, Dhaka', 23.8069, 90.3687, 22],
  ['pallabi', 'Pallabi, Mirpur, Dhaka', 23.8250, 90.3640, 12],
  ['uttara4', 'Uttara Sector 4, Dhaka', 23.8650, 90.4000, 16],
  ['uttara7', 'Uttara Sector 7, Dhaka', 23.8705, 90.3920, 18],
  ['uttara11', 'Uttara Sector 11, Dhaka', 23.8760, 90.3840, 12],
  ['gulshan1', 'Gulshan 1, Dhaka', 23.7806, 90.4166, 16],
  ['gulshan2', 'Gulshan 2, Dhaka', 23.7925, 90.4144, 14],
  ['banani', 'Banani, Dhaka', 23.7937, 90.4066, 18],
  ['baridhara', 'Baridhara, Dhaka', 23.8000, 90.4210, 8],
  ['bashundhara', 'Bashundhara R/A, Dhaka', 23.8191, 90.4526, 20],
  ['badda', 'Badda, Dhaka', 23.7806, 90.4260, 20],
  ['rampura', 'Rampura, Dhaka', 23.7610, 90.4210, 14],
  ['mohakhali', 'Mohakhali, Dhaka', 23.7780, 90.4000, 10],
  ['tejgaon', 'Tejgaon, Dhaka', 23.7640, 90.3920, 8],
  ['farmgate', 'Farmgate, Dhaka', 23.7577, 90.3897, 16],
  ['malibagh', 'Malibagh, Dhaka', 23.7490, 90.4120, 12],
  ['khilgaon', 'Khilgaon, Dhaka', 23.7510, 90.4290, 12],
  ['motijheel', 'Motijheel, Dhaka', 23.7330, 90.4172, 12],
  ['wari', 'Wari, Dhaka', 23.7180, 90.4200, 10],
  ['lalbagh', 'Lalbagh, Old Dhaka', 23.7190, 90.3880, 10],
];

// Local landmarks per area, used in post text so places feel real to each neighbourhood
export const LANDMARKS = {
  dhanmondi27: ['Road 27', 'Dhanmondi Lake', 'Shankar bus stand', 'the Road 27 mosque'],
  dhanmondi8: ['Road 8', 'Rabindra Sarobar', 'the Road 8 bridge', 'Dhanmondi Lake'],
  lalmatia: ['Block D', 'Lalmatia field', 'the Aarong crossing', 'Block F'],
  mohammadpur: ['Town Hall market', 'Asad Gate', 'Tajmahal Road', 'Krishi Market'],
  shyamoli: ['Shyamoli Square', 'Ring Road', 'the Shishu Mela crossing', 'Road 2'],
  mirpur1: ['Mirpur 1 market', 'Shah Ali Market', 'the zoo road', 'Section 1 bus stand'],
  mirpur2: ['the stadium', 'Mirpur 2 Road 6', 'Rainkhola', 'the Section 2 mosque'],
  mirpur10: ['Mirpur 10 roundabout', 'the metro station', 'Senpara', 'Kazipara'],
  pallabi: ['Pallabi metro station', 'Section 11.5', 'Pallabi thana road', 'the Section 12 field'],
  uttara4: ['Sector 4 park', 'House Building', 'Road 7', 'the Sector 4 lake'],
  uttara7: ['Sector 7 market', 'Rajlakshmi', 'Road 17', 'the Sector 7 park'],
  uttara11: ['Sector 11 Road 2', 'the Sector 11 field', 'Jamuna Future Park road', 'Sector 11 mosque'],
  gulshan1: ['Gulshan 1 circle', 'DCC market', 'Road 130', 'Gulshan Lake Park'],
  gulshan2: ['Gulshan 2 circle', 'Road 55', 'the North Gulshan park', 'Road 79'],
  banani: ['Road 11', 'Banani Lake', 'Chairman Bari', 'Banani graveyard road'],
  baridhara: ['Park Road', 'the diplomatic zone', 'Baridhara Lake', 'Road 8'],
  bashundhara: ['Block C', 'Jamuna Future Park', 'Block G playground', 'the Bashundhara gate'],
  badda: ['Uttar Badda', 'Merul Badda', 'Badda link road', 'Shahjadpur'],
  rampura: ['Rampura bridge', 'Banasree', 'DIT Road', 'Rampura TV gate'],
  mohakhali: ['Mohakhali flyover', 'the bus terminal', 'Wireless gate', 'DOHS gate'],
  tejgaon: ['Tejgaon I/A', 'Karwan Bazar', 'Love Road', 'the Tejgaon rail crossing'],
  farmgate: ['Farmgate footbridge', 'Indira Road', 'Green Road', 'Tejturi Bazar'],
  malibagh: ['Malibagh rail gate', 'Chowdhury Para', 'Malibagh market', 'Shantibagh'],
  khilgaon: ['Khilgaon flyover', 'Taltola market', 'Khilgaon rail gate', 'Goran'],
  motijheel: ['Shapla Chattar', 'the Dilkusha area', 'Arambagh', 'the Motijheel colony'],
  wari: ['Rankin Street', 'Wari Road', 'Larmini Street', 'Tikatuli'],
  lalbagh: ['Lalbagh Fort road', 'Azimpur', 'Chawkbazar', 'Lalbagh crossing'],
};

export const FIRST_M = ['Rahim', 'Karim', 'Tanvir', 'Mehedi', 'Imran', 'Shakib', 'Rafiq', 'Jamal', 'Sumon', 'Arif', 'Nayeem', 'Fahim', 'Sabbir', 'Rakib', 'Tareq', 'Hasan', 'Mahmud', 'Rashed', 'Shahriar', 'Asif', 'Zubair', 'Nafis', 'Sohel', 'Masud', 'Faisal', 'Ashraf', 'Habib', 'Rubel', 'Shuvo', 'Tamim', 'Mushfiq', 'Anwar', 'Kamrul', 'Jahid', 'Ridwan', 'Ehsan', 'Mizan', 'Saif', 'Rasel', 'Noman', 'Ayon', 'Siam', 'Tahmid', 'Shafin', 'Rifat', 'Mamun', 'Liton', 'Shohag', 'Babul', 'Ziaul'];
export const FIRST_F = ['Farhana', 'Sadia', 'Anika', 'Tasnim', 'Rina', 'Nusrat', 'Sharmin', 'Fatema', 'Ayesha', 'Nadia', 'Sumaiya', 'Tahmina', 'Laila', 'Rumana', 'Shirin', 'Jannat', 'Mim', 'Tania', 'Rehana', 'Shabnam', 'Nasrin', 'Sabrina', 'Lamia', 'Afroza', 'Kohinoor', 'Moushumi', 'Shapla', 'Ruma', 'Bristy', 'Nabila', 'Raisa', 'Tanjila', 'Sanjida', 'Mahiya', 'Ishrat', 'Maliha', 'Orin', 'Purnota', 'Shathi', 'Dilruba', 'Hasina', 'Jesmin', 'Parvin', 'Sultana', 'Zinat', 'Munira', 'Tisha', 'Ritu', 'Anjum', 'Nowshin'];
export const LAST = ['Ahmed', 'Hossain', 'Islam', 'Rahman', 'Khan', 'Chowdhury', 'Akter', 'Begum', 'Uddin', 'Mia', 'Sarker', 'Talukder', 'Bhuiyan', 'Mollah', 'Sheikh', 'Siddique', 'Haque', 'Alam', 'Karim', 'Mahmud', 'Kabir', 'Hasan', 'Das', 'Roy', 'Saha', 'Biswas', 'Paul', 'Barua', 'Gomes', 'Rozario', 'Majumder', 'Khondoker', 'Mridha', 'Patwary', 'Howlader'];

export const JOBS = ['Teacher', 'Banker', 'Software engineer', 'Doctor', 'Nurse', 'Student at DU', 'Student at BUET', 'Garments merchandiser', 'Shop owner', 'Retired government officer', 'Homemaker', 'Journalist', 'Architect', 'Pharmacist', 'NGO worker', 'Accountant', 'University lecturer', 'Graphic designer', 'Freelancer', 'Driver', 'Mother of two', 'Small business owner'];
export const INTERESTS = ['cricket', 'gardening', 'cooking', 'football', 'reading', 'photography', 'cycling', 'rooftop gardening', 'Rabindra Sangeet', 'chess', 'badminton', 'fishing', 'baking', 'volunteering', 'old Dhaka food', 'board games', 'birdwatching', 'running', 'sewing', 'carrom'];
export const BIO_BN = ['এলাকায় নতুন, সবাইকে সালাম।', 'প্রতিবেশীদের সাহায্য করতে ভালোবাসি।', 'শিক্ষক, বই পড়তে ভালোবাসি।', 'বাগান করা আর রান্না আমার শখ।', 'এই এলাকায় ২০ বছর ধরে আছি।'];

/* ---------------------------------- posts ---------------------------------- */
// {L} = a landmark in the author's area, {A} = the area's short name
export const NEWS = [
  'DESCO has announced maintenance tomorrow from 10 AM to 2 PM around {L}. Charge your phones and laptops tonight.',
  'WASA says water supply near {L} will be low on Friday morning because of pipe work. Store some water tonight.',
  'The road beside {L} is being dug up for a new drain. Expect traffic until the end of the week.',
  'Dengue alert: the city corporation is spraying around {L} this evening between 5 and 7 PM. Please keep windows closed.',
  'New speed breakers have been put up near {L}. Drive slowly, especially at night.',
  'The ward councillor’s office near {L} is distributing free birth registration forms until Thursday.',
  'Gas pressure has been low all morning around {L}. Titas says it should be normal by evening.',
  'The street lights near {L} are finally fixed after two weeks. Thanks to everyone who complained!',
  'Garbage collection in {A} will be at 7 AM instead of 9 AM from next week.',
  'Reminder: the vaccination camp for children under 5 is at the community centre near {L} on Saturday.',
  '{L} এলাকায় আগামীকাল সকাল ১০টা থেকে বিকেল ৪টা পর্যন্ত বিদ্যুৎ থাকবে না।',
  '{L} এর পাশে নতুন ড্রেনের কাজ শুরু হয়েছে, কয়েকদিন যানজট থাকতে পারে।',
];
export const GENERAL = [
  'Beautiful sunset over {L} this evening. Love this neighbourhood.',
  'Does anyone know a good tailor near {L}? Need a few kameez stitched before Eid.',
  'Which pharmacy near {L} stays open after midnight?',
  'Huge thanks to the neighbour who helped push my car out of the water near {L} yesterday!',
  'Any recommendations for a quiet café in {A} to work from?',
  'Looking for a cricket partner for weekend mornings near {L}. Anyone interested?',
  'The new bakery near {L} has amazing bakarkhani. Highly recommend.',
  'Is the rickshaw stand near {L} still there after the road work?',
  'Rooftop garden update: the tomatoes are finally red! Happy to share seedlings with anyone in {A}.',
  'Our building is starting a monthly cleanup on the first Friday. Other buildings near {L} welcome to join.',
  'Welcome to the new families who moved in near {L} this month!',
  'কেউ কি জানেন {L} এর কাছে ভালো দর্জি কোথায় আছে?',
  '{A} এর প্রতিবেশীদের সবাইকে শুভেচ্ছা। আজ আবহাওয়া খুব সুন্দর।',
];
export const HELP = [
  ['Need a ladder for an hour', 'Does anyone have a ladder I could borrow for an hour? I need to change a ceiling light near {L}.'],
  ['Home tutor for Class 8 English', 'Can anyone recommend a good home tutor for Class 8 English within walking distance of {L}?'],
  ['Urgent: O+ blood needed', 'Urgent: my father needs 2 bags of O+ blood at a hospital near {A} tonight. Please message me if you can donate.'],
  ['Help carrying a fridge', 'Could two people help me carry a fridge up to the 3rd floor near {L} on Saturday morning? Tea and snacks on me.'],
  ['Trustworthy maid recommendation', 'Looking for a trustworthy part-time house help in {A}. Any recommendations from neighbours?'],
  ['Someone to water plants', 'Going home to the village for a week. Can someone near {L} water my balcony plants? Will pay.'],
  ['Wheelchair to borrow', 'Does anyone have a wheelchair we can borrow for a month? My grandmother broke her leg. We live near {L}.'],
  ['Help with a bank form', 'My elderly neighbour needs help filling in a bank form in English. Anyone near {L} free this afternoon?'],
  ['Jump-start a car', 'Car battery is dead near {L}. Does anyone have jumper cables?'],
  ['ছাতা ধার দরকার', 'কেউ কি একটা বড় ছাতা ধার দিতে পারবেন? {L} এর কাছে থাকি।'],
];
// [title, text, price, condition, kind]
export const SALE = [
  ['Mountain bicycle, 21 gears', 'Used for six months, new tyres. Can show it near {L}.', 4500, 'good', 'sell'],
  ['Study table with chair', 'Solid wood, a few scratches. Must go before we move.', 3000, 'fair', 'sell'],
  ['Baby stroller', 'Foldable, barely used. Our daughter has outgrown it.', 2500, 'like-new', 'sell'],
  ['Samsung 32" TV', 'Works perfectly, comes with the remote and wall mount.', 9500, 'good', 'sell'],
  ['Class 9–10 textbooks (NCTB)', 'Full set, some notes in pencil. Free for anyone who needs them.', 0, 'good', 'free'],
  ['Refrigerator, Walton 250L', 'Six years old, cools well. Buyer arranges transport.', 12000, 'fair', 'sell'],
  ['Wanted: second-hand sewing machine', 'Looking for a working Singer or Butterfly machine near {A}.', null, null, 'wanted'],
  ['Office chair, ergonomic', 'Adjustable height and armrests. Bought last year.', 5500, 'like-new', 'sell'],
  ['Cricket kit for kids', 'Bat, pads, gloves and helmet for age 10–12.', 2200, 'good', 'sell'],
  ['Exchange: novels for novels', 'Have 20 Humayun Ahmed novels. Happy to swap for other Bangla fiction.', null, 'good', 'exchange'],
  ['Wall clock and two lamps', 'Moving out, everything must go this week near {L}.', 800, 'good', 'sell'],
  ['Rice cooker, Miyako 1.8L', 'Hardly used, works perfectly.', 1200, 'like-new', 'sell'],
  ['Laptop, Lenovo ThinkPad T470', 'i5, 8 GB RAM, new battery. Good for students.', 23000, 'good', 'sell'],
  ['Free: moving boxes', 'About 15 sturdy boxes, free to anyone who collects them near {L}.', 0, 'good', 'free'],
  ['Gas stove, double burner', 'Rinnai, auto ignition works. Selling because we got an induction cooker.', 2800, 'good', 'sell'],
  ['পুরনো সোফা সেট বিক্রি হবে', 'ভালো অবস্থায় আছে, {L} এর কাছে দেখা যাবে।', 7000, 'fair', 'sell'],
];
// [title, kind, text]
export const LOST = [
  ['Grey tabby cat, red collar', 'lost', 'Our cat “Mishti” went missing near {L} last night. Very friendly. Please message if you see her.'],
  ['Black wallet with NID', 'lost', 'Lost a black leather wallet with my NID and bank cards near {L}. Reward for the finder.'],
  ['Found: bunch of keys', 'found', 'Found a bunch of keys with a blue keyring near {L}. Message me with a description to collect.'],
  ['School bag, navy blue', 'lost', 'My son’s school bag was left in a rickshaw near {L}. It has his name on the books.'],
  ['Found: small brown puppy', 'found', 'A small brown puppy is wandering near {L}. We are keeping it safe for now.'],
  ['Spectacles in a red case', 'lost', 'Lost my reading glasses in a red case somewhere around {L}.'],
  ['Found: Android phone', 'found', 'Found a phone near {L}. Describe the cover and lock screen to claim it.'],
  ['Gold earring', 'lost', 'Lost one gold earring at the wedding hall near {L}. It has sentimental value.'],
  ['হারিয়ে গেছে: সাদা বিড়াল', 'lost', '{L} এর কাছে আমাদের সাদা বিড়ালটি হারিয়ে গেছে। কেউ দেখলে জানাবেন।'],
];
// [title, text, place hint, duration hours]
export const EVENTS = [
  ['Lake cleanup morning', 'Join us to clean up around {L}. Gloves and bags provided. Bring a friend!', '{L}', 3],
  ['Free health camp', 'Free blood pressure and diabetes check-ups by volunteer doctors.', 'Community centre near {L}', 5],
  ['Neighbourhood cricket match', 'Friendly tape-tennis match between buildings. All ages welcome.', '{L} field', 4],
  ['Blood donation drive', 'Organised with Sandhani. Donors get a free health check and snacks.', 'School gate near {L}', 6],
  ['Book swap evening', 'Bring books you have finished and take home new ones.', 'Rooftop near {L}', 2],
  ['Pitha utsab', 'Winter pitha festival with homemade bhapa and chitoi pitha. Bring your favourites to share.', 'Courtyard near {L}', 4],
  ['Tree planting', 'Planting 50 saplings along the road with the ward office.', '{L}', 3],
  ['Kids’ drawing competition', 'Theme: “My neighbourhood”. Paper and colours provided. Ages 5–12.', 'Community hall near {L}', 3],
  ['Self-defence workshop for women', 'Two-hour basic self-defence session with a certified trainer.', 'Club room near {L}', 2],
  ['শীতবস্ত্র বিতরণ', 'অসহায়দের মাঝে শীতের কাপড় বিতরণ। পুরনো কম্বল ও সোয়েটার দিয়ে সাহায্য করুন।', '{L}', 3],
];

export const COMMENTS = {
  general: ['So true!', 'Thanks for sharing.', 'Totally agree.', 'I was wondering the same thing.', 'Same here!', 'Good to know, thanks.', 'ধন্যবাদ শেয়ার করার জন্য।', 'Love this!'],
  news: ['Thanks for the heads-up!', 'Not again… thanks for letting us know.', 'Does this include the side lanes too?', 'Saved me a trip, thanks.', 'Any idea how long it will last?', 'জানানোর জন্য ধন্যবাদ।'],
  help: ['I can help, sending you a message.', 'I have one you can borrow.', 'Try asking at the mosque committee too.', 'I know someone good, will share their number in messages.', 'Hope you find help soon!', 'আমি সাহায্য করতে পারব, মেসেজ দিচ্ছি।'],
  sale: ['Is this still available?', 'Can you do a little less on the price?', 'Interested! Sent you a message.', 'Can I see it this evening?', 'Does it come with the charger?', 'এখনো আছে?'],
  'lost-found': ['Hope you find it soon!', 'Shared with my building group.', 'I’ll keep an eye out.', 'I think I saw something like this near the market.', 'Please update us!', 'দোয়া করি পেয়ে যাবেন।'],
  event: ['Count me in!', 'What time does it end?', 'Can kids join?', 'Great initiative, will try to come.', 'I’ll bring snacks.', 'আসব ইনশাআল্লাহ।'],
};
export const REPLIES = ['Thank you!', 'Sent you a message.', 'Yes, still available.', 'Thanks, appreciate it.', 'Will do!', 'Good idea, thanks.', 'ধন্যবাদ!'];

/* -------------------------------- services -------------------------------- */
// category → [business name patterns, descriptions, price, hours]
export const SERVICE_KINDS = {
  electrician: { names: ['{N} Electric Works', '{N} Electrical Services', 'Bright Spark Electric'], desc: 'Wiring, fans, lights, sockets, IPS and short-circuit repair. Same-day visits nearby.', price: ['Visit ৳300, parts extra', 'From ৳400 per job'], hours: ['9 AM – 9 PM, every day', '8 AM – 8 PM, closed Friday'] },
  plumber: { names: ['{N} Plumbing', 'Quick Fix Plumbing', '{N} Sanitary Works'], desc: 'Leaking taps, blocked drains, water-tank cleaning, motor and pipe fitting.', price: ['Free estimate', 'Visit ৳250'], hours: ['8 AM – 8 PM', '7 AM – 10 PM, every day'] },
  cleaning: { names: ['Sparkle Home Cleaning', '{N} Cleaning Service', 'Fresh Nest Cleaners'], desc: 'Deep cleaning for flats, sofa and carpet shampoo, move-in/move-out cleaning.', price: ['From ৳2,500 per flat', '৳1,200 per sofa set'], hours: ['9 AM – 6 PM, Sat–Thu'] },
  tutoring: { names: ['{N}’s Maths Coaching', '{N} English Tutor', 'SSC Science Corner'], desc: 'Small-group and home tuition for Class 6–12. Weekly tests and progress reports for parents.', price: ['৳2,500 per month', '৳4,000 per month, home visits'], hours: ['Sun, Tue, Thu 5–8 PM', 'Evenings, 6 days a week'] },
  carpentry: { names: ['{N} Furniture Repair', 'Woodcraft by {N}'], desc: 'Furniture repair, door and window fitting, custom shelves and kitchen cabinets.', price: ['From ৳500', 'Quote after visit'], hours: ['9 AM – 7 PM'] },
  painting: { names: ['{N} Paint House', 'ColourCraft Painters'], desc: 'Interior and exterior painting, damp treatment and wall putty. Free colour advice.', price: ['৳18 per sq ft with paint', 'Quote after visit'], hours: ['8 AM – 6 PM, Sat–Thu'] },
  'appliance-repair': { names: ['{N} AC & Fridge Service', 'CoolCare Appliance Repair'], desc: 'AC servicing and gas refill, fridge, washing machine and microwave repair.', price: ['AC service from ৳1,200', 'Visit ৳400'], hours: ['10 AM – 8 PM', '9 AM – 9 PM, every day'] },
  beauty: { names: ['{N}’s Beauty Parlour', 'Glow Home Salon', '{N} Mehendi Art'], desc: 'Bridal and party makeup, mehendi, facial and threading. Home service for women.', price: ['Mehendi from ৳800', 'Bridal package from ৳8,000'], hours: ['11 AM – 9 PM', 'By appointment'] },
  catering: { names: ['{N}’s Kitchen', 'Ghorer Khabar by {N}', 'Tiffin Box {A}'], desc: 'Homemade biryani, tehari, khichuri and daily office tiffin. Party orders for up to 80 people.', price: ['From ৳180 per plate', 'Tiffin ৳3,200 per month'], hours: ['Order by 11 AM', '7 AM – 9 PM'] },
  moving: { names: ['{N} Movers', 'Easy Shift {A}'], desc: 'House and office shifting with covered pickups, packing material and trained crew.', price: ['From ৳6,000 within Dhaka'], hours: ['7 AM – 9 PM, every day'] },
  'it-support': { names: ['{N} Computer Care', 'NetFix {A}'], desc: 'Laptop and desktop repair, Wi-Fi setup, virus removal and data recovery at home.', price: ['Visit ৳500', 'From ৳800 per job'], hours: ['10 AM – 8 PM'] },
  other: { names: ['{N} Driving School', 'Safe Wheels Driving School'], desc: 'Driving lessons for beginners in a dual-control car, with help preparing for the BRTA licence test.', price: ['৳6,000 for 12 lessons', 'From ৳600 per lesson'], hours: ['7 AM – 7 PM, every day'] },
};
export const REVIEW_TEXT = {
  5: ['Excellent work, quick and tidy.', 'Came on time and fixed it properly. Highly recommend.', 'Very honest pricing and polite.', 'Best in the area, I’ve used them three times.', 'খুব ভালো সার্ভিস, সবাইকে রেকমেন্ড করব।'],
  4: ['Good job, slightly late.', 'Reliable, would call again.', 'Did the work well, a bit pricey.', 'ভালো কাজ, একটু দেরি করেছেন।'],
  3: ['Fine, but took two visits.', 'Okay work, communication could be better.'],
  2: ['Had to call them back to fix it again.', 'Expensive for what was done.'],
  1: ['Did not show up on the agreed day.'],
};
export const REQUEST_DETAILS = {
  electrician: ['Ceiling fan makes a grinding noise and slows down.', 'Two sockets in the living room stopped working.', 'Need an IPS installed for two rooms.'],
  plumber: ['Kitchen sink drain is completely blocked.', 'Bathroom tap leaks all night.', 'Water tank on the roof needs cleaning.'],
  cleaning: ['Moving in next week, need a deep clean of a 3-bedroom flat.', 'Sofa set and two carpets need shampooing.'],
  tutoring: ['My son is in Class 9 and needs help with algebra before SSC.', 'Looking for English tuition for my daughter in Class 7.'],
  carpentry: ['Wardrobe door hinge is broken.', 'Need two bookshelves made for the study.'],
  painting: ['Two bedrooms need repainting before Eid.', 'Damp patch on the bathroom wall.'],
  'appliance-repair': ['AC is blowing warm air.', 'Fridge is not cooling properly.', 'Washing machine won’t drain.'],
  beauty: ['Mehendi for 6 people for a holud ceremony.', 'Party makeup on Friday evening.'],
  catering: ['Biryani for 40 guests on Saturday.', 'Daily lunch tiffin for an office of 8.'],
  moving: ['Shifting a 2-bedroom flat to Uttara next month.', 'Need a small pickup for a fridge and a bed.'],
  'it-support': ['Laptop is very slow and overheats.', 'Wi-Fi doesn’t reach the back bedroom.'],
  other: ['Need 12 driving lessons for a beginner.', 'Want a few refresher lessons before the licence test.'],
};

/* ------------------------------ conversations ------------------------------ */
export const CHAT_SALE = (title) => [
  ['buyer', `Hi! Is the “${title}” still available?`], ['seller', 'Yes, it is.'], ['buyer', 'Could I see it this evening?'],
  ['seller', 'Sure, after 6 works for me.'], ['buyer', 'Great, see you then.'],
];
export const CHAT_SERVICE = (name) => [
  ['client', `Hello, I saw your service “${name}”. Are you available this week?`], ['pro', 'Yes, Thursday or Saturday afternoon works.'],
  ['client', 'Saturday is perfect. Roughly how much will it cost?'], ['pro', 'I’ll give an exact price after seeing it, usually it’s within the listed range.'], ['client', 'Okay, thank you!'],
];
export const CHAT_GENERAL = [
  [['a', 'Assalamu alaikum! Are you joining the cleanup on Saturday?'], ['b', 'Walaikum assalam, yes inshallah. You?'], ['a', 'Yes, I’ll bring extra gloves.']],
  [['a', 'Thanks for helping with the fridge yesterday!'], ['b', 'Anytime, that’s what neighbours are for.']],
  [['a', 'Did your electricity come back?'], ['b', 'Just now, about 10 minutes ago.'], ['a', 'Ours too, finally.']],
  [['a', 'আপনার বিড়ালটা পাওয়া গেছে?'], ['b', 'হ্যাঁ! পাশের বিল্ডিংয়ের ছাদে ছিল। অনেক ধন্যবাদ খোঁজার জন্য।']],
  [['a', 'Can you recommend a good doctor nearby for kids?'], ['b', 'Dr. Rahman at the clinic near the market is very good with children.'], ['a', 'Thank you, will book an appointment.']],
];

/* --------------------------------- alerts --------------------------------- */
export const ALERTS = [
  ['Water main burst near {L}', 'WASA is repairing a burst main. Expect low water pressure until evening and avoid the flooded section.', 'high'],
  ['Fire at a shop near {L}', 'Fire service is on site. Keep away from the area and keep the road clear for emergency vehicles.', 'critical'],
  ['Waterlogging after heavy rain at {L}', 'Knee-deep water on the main road. Use the side lanes if you can.', 'medium'],
  ['Gas leak smell reported near {L}', 'Titas has been called. Do not light stoves or smoke near the area until it is checked.', 'high'],
  ['Road closed for a rally near {L}', 'Expect heavy traffic from 2 PM to 6 PM. Plan another route.', 'low'],
];
