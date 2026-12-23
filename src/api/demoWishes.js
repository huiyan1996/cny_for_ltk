/** Sample wishes shown when the backend is not connected (demo mode). Every wish is a polaroid. */
const w = (id, nickname, originalLang, zh, en, th, daysAgo) => ({
  _id: 'demo-' + id,
  nickname,
  originalLang,
  content: { original: { zh, en, th }[originalLang], zh, en, th },
  ornamentType: 'polaroid',
  photo: { src: `/presets/preset-${String(id).padStart(2, '0')}.webp` },
  frame: ['gold', 'red', 'gold', 'black'][id % 4], // a mix of frame colours
  createdAt: new Date(Date.now() - daysAgo * 864e5).toISOString(),
});

export const DEMO_WISHES = [
  w(1, '小雪', 'zh', '新年快乐！愿你新的一年平安喜乐，万事胜意。', 'Happy New Year! May the new year bring you peace, joy and everything you wish for.', 'สวัสดีปีใหม่! ขอให้ปีใหม่นี้สงบสุข มีความสุข และสมหวังทุกประการ', 0.05),
  w(2, 'Ming', 'zh', '鞭炮响过，旧的一年就翻篇了。新的一年，继续一起走。', 'Once the firecrackers have gone off, the old year is behind us. Let us keep walking together in the new one.', 'พอเสียงประทัดจบ ปีเก่าก็ผ่านไปแล้ว ปีใหม่นี้เดินไปด้วยกันต่อนะ', 0.2),
  w(3, 'Emma', 'en', '新春快乐！愿你的每一天都像烟花一样明亮。🎆', 'Happy Lunar New Year! May every day of yours shine like fireworks. 🎆', 'สุขสันต์วันตรุษจีน! ขอให้ทุกวันของคุณสว่างไสวเหมือนพลุ 🎆', 0.4),
  w(4, '阿杰', 'zh', '年夜饭的饺子里，我包了一个最甜的给你。', 'Among the New Year\'s Eve dumplings, I wrapped the sweetest one for you.', 'ในเกี๊ยวคืนวันส่งท้ายปี ฉันห่อชิ้นที่หวานที่สุดไว้ให้คุณ', 0.6),
  w(5, 'Nok', 'th', '恭喜发财！愿你身体健康，笑口常开。', 'Gong xi fa cai! Wishing you good health and plenty of laughter.', 'ซินเจียยู่อี่ ซินนี้ฮวดไช้! ขอให้สุขภาพแข็งแรง ยิ้มได้ทุกวันนะ', 0.8),
  w(6, '橙子', 'zh', '送你一颗橘子，大吉大利，甜甜蜜蜜！🍊', 'A mandarin for you: good luck, and a sweet year ahead! 🍊', 'ส้มหนึ่งลูกสำหรับคุณ ขอให้โชคดีและเป็นปีที่หวานชื่น! 🍊', 1),
  w(7, 'Lily', 'en', '红包已备好，里面装的全是爱。🧧', 'Your red envelope is ready, and it is filled with love. 🧧', 'อั่งเปาพร้อมแล้ว ข้างในมีแต่ความรัก 🧧', 1.4),
  w(8, 'น้องฟ้า', 'th', '愿你明年身体健康，非常幸福！', 'Wishing you good health and lots of happiness next year!', 'ขอให้ปีหน้าสุขภาพแข็งแรง มีความสุขมาก ๆ นะ', 1.6),
  w(9, '小羊', 'zh', '羊年到，喜气洋洋！', 'The Year of the Goat is here. May it be full of joy!', 'ปีแพะมาถึงแล้ว ขอให้เต็มไปด้วยความสุข!', 2),
  w(10, 'Jack', 'en', '感谢今年遇到的每一位朋友。', 'Grateful for every friend I met this year.', 'ขอบคุณเพื่อนทุกคนที่ได้พบในปีนี้', 2.2),
  w(11, 'Somchai', 'th', '愿每个人的梦想都成真。', "May everyone's dreams come true.", 'ขอให้ความฝันของทุกคนเป็นจริง', 2.5),
  w(12, '团团', 'zh', '一碗汤圆，一家团圆。想你的时候就抬头看看烟花。', 'A bowl of tangyuan, a family together. When I miss you, I look up at the fireworks.', 'บัวลอยหนึ่งชาม ครอบครัวพร้อมหน้า เวลาคิดถึงคุณ ฉันจะเงยหน้ามองพลุ', 3),
  w(13, 'Noah', 'en', '新年新气象，去做你热爱的事吧！', 'New year, new start. Go and do what you love!', 'ปีใหม่ เริ่มต้นใหม่ ไปทำสิ่งที่คุณรักเถอะ!', 3.2),
  w(14, '阿圆', 'zh', '愿世界和平，猫猫狗狗都有家。🐱🐶', 'World peace, and a home for every cat and dog. 🐱🐶', 'ขอให้โลกสงบสุข น้องหมาน้องแมวทุกตัวมีบ้าน 🐱🐶', 3.5),
  w(15, 'แพรว', 'th', '新年快乐，爱你们每一个人！', 'Happy New Year, love you all!', 'สวัสดีปีใหม่ รักทุกคนนะ', 4),
  w(16, '春生', 'zh', '门上贴了福字，窗外开了梅花，就等你来。', 'The 福 is on the door and the plum trees are in bloom. All we need now is you.', 'ติดตัวฝูไว้ที่ประตูแล้ว ดอกเหมยก็บานแล้ว รอแค่คุณมา', 4.5),
  w(17, 'Mia', 'en', '守岁到零点，第一个愿望留给你。', 'I stayed up until midnight and kept my first wish for you.', 'ฉันอยู่จนถึงเที่ยงคืน และเก็บคำอธิษฐานแรกไว้ให้คุณ', 5),
  w(18, '糖糖', 'zh', '愿你的新年像糖葫芦，红红火火，又脆又甜。', 'May your new year be like candied hawthorn: bright red, crisp and sweet.', 'ขอให้ปีใหม่ของคุณเหมือนถังหูลู่ แดงสด กรอบ และหวาน', 6),
];
