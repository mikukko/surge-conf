const $ = new Env("V2EX");
$.cookieKey = "chavy_cookie_v2ex";
$.headerKey = "chavy_headers_v2ex";
const V2EX_HOME_URL = "https://www.v2ex.com/";
const V2EX_DAILY_URL = "https://www.v2ex.com/mission/daily";
const V2EX_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

!(async () => {
  const cookieVal = $.getdata($.cookieKey);
  if (!cookieVal) {
    $.msg($.name, "签到失败", "请先获取Cookie");
    return;
  }
  const capturedHeaders = $.getjson($.headerKey, {});
  await sign(cookieVal, capturedHeaders);
})()
  .catch((e) => $.logErr(e))
  .finally(() => $.done());

function sign(cookieVal, capturedHeaders) {
  return new Promise((resolve) => {
    const options = {
      url: V2EX_HOME_URL,
      headers: getV2exHeaders(cookieVal, capturedHeaders),
    };
    $.get(options, (err, resp, data) => {
      try {
        if (err) {
          $.msg($.name, "签到失败", err);
          return;
        }
        if (hasDailyMissionEntry(data)) {
          const once = getOnce(data);
          if (once) {
            const updatedCookie = mergeSetCookie(
              cookieVal,
              resp && resp.headers && (resp.headers["Set-Cookie"] || resp.headers["set-cookie"])
            );
            $.log(`首页once: ${once}`);
            $.log(`Cookie字段: ${getCookieNames(updatedCookie).join(",")}`);
            signMission(updatedCookie, capturedHeaders, once, V2EX_HOME_URL).then(resolve);
            return;
          }
          $.log("首页发现每日任务入口，但未找到once，回退到任务页");
          signDailyPage(cookieVal, capturedHeaders).then(resolve);
          return;
        } else {
          signDailyPage(cookieVal, capturedHeaders).then(resolve);
          return;
        }
      } catch (e) {
        $.logErr(e, resp);
        $.msg($.name, "签到失败", "详见日志");
      }
      resolve();
    });
  });
}

function signDailyPage(cookieVal, capturedHeaders) {
  return new Promise((resolve) => {
    const options = {
      url: V2EX_DAILY_URL,
      headers: getV2exHeaders(cookieVal, capturedHeaders),
    };
    $.get(options, (err, resp, data) => {
      try {
        if (err) {
          $.msg($.name, "签到失败", err);
          return;
        }
        if (isMissionRedeemed(data)) {
          $.msg($.name, "签到跳过", "今天已经签过了");
        } else {
          const once = getOnce(data);
          if (once) {
            const updatedCookie = mergeSetCookie(
              cookieVal,
              resp && resp.headers && (resp.headers["Set-Cookie"] || resp.headers["set-cookie"])
            );
            $.log(`任务页once: ${once}`);
            $.log(`Cookie字段: ${getCookieNames(updatedCookie).join(",")}`);
            signMission(updatedCookie, capturedHeaders, once, V2EX_DAILY_URL).then(resolve);
            return;
          } else if (!hasMissionClaimButton(data)) {
            $.msg($.name, "签到跳过", "今天已经签过了");
          } else {
            $.msg($.name, "签到失败", "未找到once参数");
          }
        }
      } catch (e) {
        $.logErr(e, resp);
        $.msg($.name, "签到失败", "详见日志");
      }
      resolve();
    });
  });
}

async function signMission(cookieVal, capturedHeaders, code, referer) {
  try {
    const xhrResult = await requestRedeem(cookieVal, capturedHeaders, code, "xhr", referer);
    if (isMissionRedeemed(xhrResult.data)) {
      $.msg($.name, "签到成功", "");
      return;
    }
    if (await verifyMissionStatus(cookieVal, capturedHeaders)) {
      $.msg($.name, "签到成功", "已通过任务页确认");
      return;
    }

    const fallbackOnce = getOnce(xhrResult.data) || code;
    $.log(`XHR领取未成功，尝试导航请求 once: ${fallbackOnce}`);
    const navigateResult = await requestRedeem(
      cookieVal,
      capturedHeaders,
      fallbackOnce,
      "navigate",
      referer
    );
    if (isMissionRedeemed(navigateResult.data)) {
      $.msg($.name, "签到成功", "");
      return;
    }
    if (await verifyMissionStatus(cookieVal, capturedHeaders)) {
      $.msg($.name, "签到成功", "已通过任务页确认");
      return;
    }

    $.msg($.name, "签到失败", "详见日志");
    $.log(`签到失败状态码: ${navigateResult.resp && navigateResult.resp.status}`);
    $.log(`签到失败: ${navigateResult.data}`);
  } catch (e) {
    $.logErr(e);
    $.msg($.name, "签到失败", String(e));
  }
}

function requestRedeem(cookieVal, capturedHeaders, code, mode, referer) {
  return new Promise((resolve, reject) => {
    const options = {
      url: `https://www.v2ex.com/mission/daily/redeem?once=${code}`,
      headers:
        mode === "xhr"
          ? getV2exXhrHeaders(cookieVal, capturedHeaders, referer)
          : getV2exHeaders(cookieVal, capturedHeaders, referer),
    };
    $.get(options, (err, resp, data) => {
      if (err) {
        reject(err);
      } else {
        resolve({ resp, data });
      }
    });
  });
}

function verifyMissionStatus(cookieVal, capturedHeaders) {
  return new Promise((resolve) => {
    const options = {
      url: V2EX_DAILY_URL,
      headers: getV2exHeaders(cookieVal, capturedHeaders),
    };
    $.get(options, (err, resp, data) => {
      if (err) {
        $.logErr(err, resp);
        resolve(false);
        return;
      }
      resolve(isMissionRedeemed(data) || !hasMissionClaimButton(data));
    });
  });
}

function getOnce(data) {
  const redeemMatch = data.match(/\/mission\/daily\/redeem\?once=(\d+)/);
  if (redeemMatch) {
    return redeemMatch[1];
  }

  const onceMatch = data.match(/\bonce=(\d+)/);
  return onceMatch && onceMatch[1];
}

function isMissionRedeemed(data) {
  return (
    data.indexOf("每日登录奖励已领取") >= 0 ||
    /class=["'][^"']*\bfa-ok-sign\b/.test(data)
  );
}

function hasMissionClaimButton(data) {
  return /<input[^>]*value=["']领取/.test(data);
}

function hasDailyMissionEntry(data) {
  return /href=["']\/mission\/daily["']/.test(data);
}

function mergeSetCookie(cookieVal, setCookie) {
  if (!setCookie) {
    return cookieVal;
  }

  const cookies = {};
  cookieVal.split(";").forEach((item) => {
    const separator = item.indexOf("=");
    if (separator <= 0) {
      return;
    }
    cookies[item.slice(0, separator).trim()] = item.slice(separator + 1).trim();
  });

  const setCookieList = Array.isArray(setCookie) ? setCookie : [setCookie];
  setCookieList.forEach((item) => {
    String(item)
      .split(/,(?=[^;,]+=)/)
      .forEach((cookie) => {
        const pair = cookie.split(";")[0];
        const separator = pair.indexOf("=");
        if (separator <= 0) {
          return;
        }
        cookies[pair.slice(0, separator).trim()] = pair.slice(separator + 1).trim();
      });
  });

  return Object.keys(cookies)
    .map((key) => `${key}=${cookies[key]}`)
    .join("; ");
}

function getCookieNames(cookieVal) {
  return cookieVal
    .split(";")
    .map((item) => item.split("=")[0].trim())
    .filter(Boolean);
}

function getV2exHeaders(cookieVal, capturedHeaders, referer) {
  capturedHeaders = capturedHeaders || {};
  const headers = {
    ...capturedHeaders,
    Cookie: cookieVal,
    "User-Agent": capturedHeaders["User-Agent"] || V2EX_USER_AGENT,
    Accept:
      capturedHeaders.Accept ||
      "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language":
      capturedHeaders["Accept-Language"] || "zh-CN,zh-Hans;q=0.9,en;q=0.8",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": referer ? "same-origin" : "none",
  };
  if (referer) {
    headers.Referer = referer;
    headers["Sec-Fetch-User"] = "?1";
  }
  return headers;
}

function getV2exXhrHeaders(cookieVal, capturedHeaders, referer) {
  const headers = getV2exHeaders(cookieVal, capturedHeaders, referer);
  headers.Accept = "*/*";
  headers["X-Requested-With"] = "XMLHttpRequest";
  headers["Sec-Fetch-Dest"] = "empty";
  headers["Sec-Fetch-Mode"] = "cors";
  headers["Sec-Fetch-Site"] = "same-origin";
  delete headers["Sec-Fetch-User"];
  delete headers["Upgrade-Insecure-Requests"];
  return headers;
}

/***************** Env *****************/
// prettier-ignore
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise((e, i) => { s.call(this, t, (t, s, r) => { t ? i(t) : e(s) }) }) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } isNode() { return "undefined" != typeof module && !!module.exports } isQuanX() { return "undefined" != typeof $task } isSurge() { return "undefined" != typeof $httpClient && "undefined" == typeof $loon } isLoon() { return "undefined" != typeof $loon } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; const i = this.getdata(t); if (i) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise(e => { this.get({ url: t }, (t, s, i) => e(i)) }) } runScript(t, e) { return new Promise(s => { let i = this.getdata("@chavy_boxjs_userCfgs.httpapi"); i = i ? i.replace(/\n/g, "").trim() : i; let r = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); r = r ? 1 * r : 20, r = e && e.timeout ? e.timeout : r; const [o, h] = i.split("@"), a = { url: `http://${h}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: r }, headers: { "X-Key": o, Accept: "*/*" } }; this.post(a, (t, e, i) => s(i)) }).catch(t => this.logErr(t)) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), i = !s && this.fs.existsSync(e); if (!s && !i) return {}; { const i = s ? t : e; try { return JSON.parse(this.fs.readFileSync(i)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), i = !s && this.fs.existsSync(e), r = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, r) : i ? this.fs.writeFileSync(e, r) : this.fs.writeFileSync(t, r) } } lodash_get(t, e, s) { const i = e.replace(/\[(\d+)\]/g, ".$1").split("."); let r = t; for (const t of i) if (r = Object(r)[t], void 0 === r) return s; return r } lodash_set(t, e, s) { return Object(t) !== t ? t : (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce((t, s, i) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[i + 1]) >> 0 == +e[i + 1] ? [] : {}, t)[e[e.length - 1]] = s, t) } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, i] = /^@(.*?)\.(.*?)$/.exec(t), r = s ? this.getval(s) : ""; if (r) try { const t = JSON.parse(r); e = t ? this.lodash_get(t, i, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, i, r] = /^@(.*?)\.(.*?)$/.exec(e), o = this.getval(i), h = i ? "null" === o ? null : o || "{}" : "{}"; try { const e = JSON.parse(h); this.lodash_set(e, r, t), s = this.setval(JSON.stringify(e), i) } catch (e) { const o = {}; this.lodash_set(o, r, t), s = this.setval(JSON.stringify(o), i) } } else s = this.setval(t, e); return s } getval(t) { return this.isSurge() || this.isLoon() ? $persistentStore.read(t) : this.isQuanX() ? $prefs.valueForKey(t) : this.isNode() ? (this.data = this.loaddata(), this.data[t]) : this.data && this.data[t] || null } setval(t, e) { return this.isSurge() || this.isLoon() ? $persistentStore.write(t, e) : this.isQuanX() ? $prefs.setValueForKey(t, e) : this.isNode() ? (this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0) : this.data && this.data[e] || null } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"]), this.isSurge() || this.isLoon() ? (this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, (t, s, i) => { !t && s && (s.body = i, s.statusCode = s.status), e(t, s, i) })) : this.isQuanX() ? (this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then(t => { const { statusCode: s, statusCode: i, headers: r, body: o } = t; e(null, { status: s, statusCode: i, headers: r, body: o }, o) }, t => e(t))) : this.isNode() && (this.initGotEnv(t), this.got(t).on("redirect", (t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } }).then(t => { const { statusCode: s, statusCode: i, headers: r, body: o } = t; e(null, { status: s, statusCode: i, headers: r, body: o }, o) }, t => { const { message: s, response: i } = t; e(s, i, i && i.body) })) } post(t, e = (() => { })) { if (t.body && t.headers && !t.headers["Content-Type"] && (t.headers["Content-Type"] = "application/x-www-form-urlencoded"), t.headers && delete t.headers["Content-Length"], this.isSurge() || this.isLoon()) this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.post(t, (t, s, i) => { !t && s && (s.body = i, s.statusCode = s.status), e(t, s, i) }); else if (this.isQuanX()) t.method = "POST", this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then(t => { const { statusCode: s, statusCode: i, headers: r, body: o } = t; e(null, { status: s, statusCode: i, headers: r, body: o }, o) }, t => e(t)); else if (this.isNode()) { this.initGotEnv(t); const { url: s, ...i } = t; this.got.post(s, i).then(t => { const { statusCode: s, statusCode: i, headers: r, body: o } = t; e(null, { status: s, statusCode: i, headers: r, body: o }, o) }, t => { const { message: s, response: i } = t; e(s, i, i && i.body) }) } } time(t) { let e = { "M+": (new Date).getMonth() + 1, "d+": (new Date).getDate(), "H+": (new Date).getHours(), "m+": (new Date).getMinutes(), "s+": (new Date).getSeconds(), "q+": Math.floor(((new Date).getMonth() + 3) / 3), S: (new Date).getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, ((new Date).getFullYear() + "").substr(4 - RegExp.$1.length))); for (let s in e) new RegExp("(" + s + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? e[s] : ("00" + e[s]).substr(("" + e[s]).length))); return t } msg(e = t, s = "", i = "", r) { const o = t => { if (!t) return t; if ("string" == typeof t) return this.isLoon() ? t : this.isQuanX() ? { "open-url": t } : this.isSurge() ? { url: t } : void 0; if ("object" == typeof t) { if (this.isLoon()) { let e = t.openUrl || t.url || t["open-url"], s = t.mediaUrl || t["media-url"]; return { openUrl: e, mediaUrl: s } } if (this.isQuanX()) { let e = t["open-url"] || t.url || t.openUrl, s = t["media-url"] || t.mediaUrl; return { "open-url": e, "media-url": s } } if (this.isSurge()) { let e = t.url || t.openUrl || t["open-url"]; return { url: e } } } }; this.isMute || (this.isSurge() || this.isLoon() ? $notification.post(e, s, i, o(r)) : this.isQuanX() && $notify(e, s, i, o(r))); let h = ["", "==============📣系统通知📣=============="]; h.push(e), s && h.push(s), i && h.push(i), console.log(h.join("\n")), this.logs = this.logs.concat(h) } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { const s = !this.isSurge() && !this.isQuanX() && !this.isLoon(); s ? this.log("", `❗️${this.name}, 错误!`, t.stack) : this.log("", `❗️${this.name}, 错误!`, t) } wait(t) { return new Promise(e => setTimeout(e, t)) } done(t = {}) { const e = (new Date).getTime(), s = (e - this.startTime) / 1e3; this.log("", `🔔${this.name}, 结束! 🕛 ${s} 秒`), this.log(), (this.isSurge() || this.isQuanX() || this.isLoon()) && $done(t) } }(t, e) }
