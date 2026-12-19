// CEFR (Multilevel) Speaking — namuna savollar banki. Admin paneldan tahrirlanadi.
// part: '1.1' — shaxsiy savol, '1.2' — ikki rasm + 2 savol, '2' — bitta rasm + 3 savol, '3' — mavzu + for/against.
// Rasmlar admin paneldan yuklanadi; yuklanmaguncha caption (tavsif) ko'rsatiladi.
module.exports = [
  // ---- Part 1.1 ----
  { part: '1.1', title: 'What is your favorite food?' },
  { part: '1.1', title: 'What do you usually do at the weekend?' },
  { part: '1.1', title: 'Do you prefer mornings or evenings? Why?' },
  { part: '1.1', title: 'What kind of music do you like?' },
  { part: '1.1', title: 'How do you usually get to school or work?' },
  { part: '1.1', title: 'What is your favorite season of the year?' },
  { part: '1.1', title: 'Do you like reading books? Why or why not?' },
  { part: '1.1', title: 'Who is your best friend and why?' },
  { part: '1.1', title: 'What do you like most about your hometown?' },
  { part: '1.1', title: 'How often do you use social media?' },
  { part: '1.1', title: 'What sport do you enjoy watching or playing?' },
  { part: '1.1', title: 'What would you like to learn in the future?' },

  // ---- Part 1.2 ----
  {
    part: '1.2', title: 'Travelling',
    caption: 'Picture 1: a woman travelling by plane. Picture 2: a man travelling by train.',
    questions: ['What do you see in these pictures?', 'Which way of travelling do you prefer and why?'],
  },
  {
    part: '1.2', title: 'Shopping',
    caption: 'Picture 1: people shopping at a busy bazaar. Picture 2: a young man shopping online at home.',
    questions: ['What do you see in these pictures?', 'Where do you prefer to buy things and why?'],
  },
  {
    part: '1.2', title: 'Free time',
    caption: 'Picture 1: teenagers playing football in a park. Picture 2: a boy playing video games alone in his room.',
    questions: ['What do you see in these pictures?', 'How do young people in your country spend their free time?'],
  },

  // ---- Part 2 ----
  {
    part: '2', title: 'Decisions',
    caption: 'A man standing in front of a wall with three arrows pointing in different directions.',
    questions: ['Describe a hard decision you made.', 'Tell about the factors that help decision making.', 'Why is it hard to decide for some people?'],
  },
  {
    part: '2', title: 'Exams and stress',
    caption: 'A tired student studying late at night at a desk full of books.',
    questions: ['Describe a time when you prepared for an important exam.', 'What helps students deal with stress?', 'Do you think exams are the best way to test knowledge? Why?'],
  },
  {
    part: '2', title: 'Family',
    caption: 'A big family of three generations having dinner together at home.',
    questions: ['Describe a family tradition that is important to you.', 'Why do families spend less time together nowadays?', 'How can families keep strong relationships?'],
  },

  // ---- Part 3 ----
  {
    part: '3', title: 'Advantages and disadvantages of video games on children.',
    pros: ['They can help children think faster and solve problems better.', 'Multiplayer games teach children how to work with others.', 'Playing games improves eye focus.'],
    cons: ['Children might play too much and ignore school or other important things.', 'Some games have violence or bad language, which affects them.', 'Playing for long hours makes them sick.'],
  },
  {
    part: '3', title: 'Students should wear school uniforms.',
    pros: ['Uniforms make all students look equal.', 'Parents spend less time and money choosing clothes.', 'Uniforms help students feel part of the school.'],
    cons: ['Students cannot show their personality.', 'Uniforms can be uncomfortable in hot or cold weather.', 'Buying several uniforms can be expensive for families.'],
  },
  {
    part: '3', title: 'Living in a big city is better than living in the countryside.',
    pros: ['There are more jobs and higher salaries.', 'Universities, hospitals and shops are close.', 'There are many places for entertainment.'],
    cons: ['The air is polluted and the streets are noisy.', 'Housing and daily life are expensive.', 'People have less contact with nature.'],
  },
  {
    part: '3', title: 'Online learning should replace traditional classes.',
    pros: ['Students can study at any time and from any place.', 'It saves time and money on transport.', 'Students can watch lessons again many times.'],
    cons: ['Students have less contact with teachers and classmates.', 'Some families do not have good internet or computers.', 'It is hard to stay focused at home.'],
  },
];
