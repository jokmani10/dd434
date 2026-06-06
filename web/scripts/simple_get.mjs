const res = await fetch('http://localhost:3000/api/test-sort');
const txt = await res.text();
console.log('STATUS', res.status);
console.log(txt.slice(0, 2000));
