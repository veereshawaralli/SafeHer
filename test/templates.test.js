const test=require("node:test");
const assert=require("node:assert/strict");
const {alertTemplate,verificationTemplate,passwordChangedTemplate}=require("../alert-templates");
const {logoUrl}=require("../email-layout");

// A single decorative Guardian image is allowed. No sender markup can add another.
function checkBrand(html) {
  const images=html.match(/<img\b[^>]*>/gi) || [];
  assert.equal(images.length,1);
  assert.ok(images[0].includes('src="'+logoUrl(process.env)+'"'));
  assert.ok(images[0].includes('alt=""'));
  assert.match(html,/Safe<span[^>]*>Her<\/span>/);
  assert.doesNotMatch(html,/<script|<iframe|onerror=|src=x>/i);
}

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
  checkBrand(msg.html);
  assert.doesNotMatch(msg.whatsapp,/\*test\*|B\n<img/);
  assert.match(msg.whatsapp,/^🚨 \*SafeHer • SOS alert\*/);
});

test("signup code is selectable with leading zeros and absent from the subject and preheader",()=>{
  const {subject,html,text}=verificationTemplate("004321",10);
  assert.ok(text.includes("004321"));
  assert.equal(html.split("004321").length,2);
  assert.ok(html.includes(">004321</p>"));
  assert.doesNotMatch(subject+html.split("</div>")[0],/004321/);
  checkBrand(html);
  assert.doesNotMatch(html,/href=/i);
  assert.throws(()=>verificationTemplate("<tag>",10),TypeError);
});

test("Every email has the same logo and remains actionable without images",()=>{
  const live={url:"https://example.invalid/track.html#123",expires:Date.now()+3600000,updated:Date.now()};
  const ack="https://example.invalid/ack.html#456";
  for (const kind of ["sos","journey","journey-start"]) {
    const msg=alertTemplate("Ananya",kind,17,76,new Date(),live,ack);
    checkBrand(msg.html);
    const body=msg.html.replace(/<img[^>]*>/g,"");
    assert.ok(body.includes('href="'+live.url+'"'));
    assert.equal(body.includes('href="'+ack+'"'),kind!=="journey-start");
    assert.ok(body.includes("Open in Google Maps"));
    assert.ok(body.includes("Ananya"));
    assert.ok(!msg.whatsapp.includes("guardian.png"));
    assert.ok(!msg.text.includes("guardian.png"));
    if (kind==="journey-start") assert.doesNotMatch(body,/Confirm receipt/);
  }
  for (const reset of [true,false]) {
    const msg=verificationTemplate("000187",10,reset);
    checkBrand(msg.html);
    assert.equal(msg.html.split("000187").length,2);
    assert.doesNotMatch(msg.subject+msg.html.split("</div>")[0],/000187/);
    assert.doesNotMatch(msg.html,/href=/i);
  }
  const notice=passwordChangedTemplate();
  checkBrand(notice.html);
  assert.match(notice.html,/Password changed/);
  assert.doesNotMatch(notice.html,/href=/i);
});

test("The logo uses only an HTTPS site origin, never a private link or local file",()=>{
  assert.equal(logoUrl({PUBLIC_BASE_URL:"https://safe.example"}),"https://safe.example/guardian.png");
  assert.equal(logoUrl({RENDER_EXTERNAL_URL:"https://app.onrender.com"}),"https://app.onrender.com/guardian.png");
  for (const url of ["http://localhost:3000","https://site.example/path#secret","https://user:password@site.example","javascript:alert(1)",""]) {
    assert.equal(logoUrl({PUBLIC_BASE_URL:url}),"https://safeher-wd9a.onrender.com/guardian.png");
  }
});

test("A receipt remains available without location and is never shown without a link",()=>{
  const link="https://example.invalid/ack.html#123";
  const withLink=alertTemplate("Asha","sos",null,null,new Date(),null,link);
  assert.ok(withLink.html.includes('href="'+link+'"'));
  assert.match(withLink.html,/No location/);
  assert.doesNotMatch(withLink.html,/maps.google|View live location/);
  assert.doesNotMatch(alertTemplate("Asha","journey",12,34).html,/Confirm receipt/);
  const start=alertTemplate("Asha","journey-start",null,null);
  assert.match(start.html,/No location was recorded at the start of the journey/);
  assert.doesNotMatch(start.html,/SOS|Confirm receipt/);
});
