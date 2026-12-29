const test=require("node:test");
const assert=require("node:assert/strict");
const {alertTemplate}=require("../alert-templates");

for (const kind of ["sos","journey"]) {
  test(kind+" shows one consistent location and local alert time across formats",()=>{
    const msg=alertTemplate("Asha",kind,0,-73.04,new Date("2026-12-28T20:30:00Z"));
    for(const format of [msg.html,msg.text,msg.whatsapp]) {
      assert.ok(format.includes("Asha"));
      assert.match(format,/29 Dec 2026, 2:00 am IST/i);
      assert.equal(format.split("https://maps.google.com/?q=0,-73.04").length,2);
      assert.ok(format.includes(kind==="journey"?"Journey starting point":"Location at SOS"));
    }
    assert.match(msg.whatsapp,/\*Please call them now\.\*/);
    assert.doesNotMatch(msg.subject,/Asha|maps.google.com/);
  });
  test(kind+" omits broken links without a valid location",()=>{
    for(const [x,y] of [[null,0],[0,undefined],[0,181],[Infinity,24],["0",5]]) {
      const msg=alertTemplate("Asha",kind,x,y);
      for (const body of [msg.text,msg.whatsapp,msg.html]) {
        assert.doesNotMatch(body,/maps\.google|href=|Open in Google Maps|undefined|NaN/);
        assert.match(body,/No location/);
      }
    }
  });
}
test("escapes names and prevents markup or newlines changing the alert",()=>{
  const msg=alertTemplate("A & B\n<img src=x> *test*","sos",1,2);
  assert.match(msg.html,/A &amp; B &lt;img src=x&gt;/);
  assert.doesNotMatch(msg.html,/<img|<script/);
  assert.doesNotMatch(msg.whatsapp,/\*test\*|B\n<img/);
  assert.match(msg.whatsapp,/^🚨 \*SafeHer • SOS alert\*/);
});

test("signup code is selectable with leading zeros and absent from the subject and preheader",()=>{
  const {verificationTemplate}=require("../alert-templates");
  const {subject,html,text}=verificationTemplate("004321",10);
  assert.ok(text.includes("004321"));
  assert.equal(html.split("004321").length,2);
  assert.ok(html.includes(">004321</p>"));
  assert.doesNotMatch(subject+html.split("</div>")[0],/004321/);
  assert.doesNotMatch(html,/<script|<img|href=/i);
  assert.throws(()=>verificationTemplate("<tag>",10),TypeError);
});
