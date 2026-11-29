import nodemailer from 'nodemailer';
import env from '../config/env.js';
import { AppError } from './AppError.js';

let transporter;
export const outbox = []; // last messages, used by tests and dev logging

function getTransport() {
  if (transporter !== undefined) return transporter;
  transporter = env.smtpEnabled
    ? nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT ?? 587,
        secure: (env.SMTP_PORT ?? 587) === 465,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS.replace(/\s+/g, '') }, // app passwords are often pasted with spaces
        connectionTimeout: 10_000,
      })
    : null;
  return transporter;
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const CHROME = {
  en: { paste: 'Or paste this link into your browser:', ignore: "If you didn't request this, you can safely ignore this email." },
  bn: { paste: 'অথবা এই লিংকটি ব্রাউজারে পেস্ট করুন:', ignore: 'আপনি এটি না চেয়ে থাকলে এই ইমেইলটি উপেক্ষা করুন।' },
};

function layout({ heading, body, cta, url, footnote, lang = 'en' }) {
  const c = CHROME[lang] ?? CHROME.en;
  return `<!doctype html><html lang="${lang}"><body style="margin:0;background:#f6f1e8;font-family:Segoe UI,Helvetica,Arial,'Noto Sans Bengali','Hind Siliguri',sans-serif;color:#1c2420">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
  <table role="presentation" width="100%" style="max-width:520px;background:#fffdf9;border:1px solid #e6dccb;border-radius:14px">
  <tr><td style="padding:28px 32px 8px;font-size:20px;font-weight:700;color:#1f4d3a">Neighborly</td></tr>
  <tr><td style="padding:8px 32px 0"><h1 style="font-size:22px;margin:0 0 12px">${escapeHtml(heading)}</h1>
  <p style="font-size:15px;line-height:1.6;margin:0 0 20px">${body}</p>
  ${cta ? `<a href="${escapeHtml(url)}" style="display:inline-block;background:#1f4d3a;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600">${escapeHtml(cta)}</a>
  <p style="font-size:12px;color:#6b706c;margin:20px 0 0;word-break:break-all">${c.paste}<br>${escapeHtml(url)}</p>` : ''}
  </td></tr>
  <tr><td style="padding:24px 32px 28px;font-size:12px;color:#6b706c">${footnote ?? c.ignore}</td></tr>
  </table></td></tr></table></body></html>`;
}

export async function sendMail({ to, subject, text, html }) {
  const message = { from: env.MAIL_FROM, to, subject, text, html };
  outbox.push(message);
  if (outbox.length > 50) outbox.shift();

  const transport = getTransport();
  if (!transport) {
    if (!env.isTest) {
      console.log(`\n📧 [dev mail] To: ${to}\n   Subject: ${subject}\n   ${text.split('\n').join('\n   ')}\n`);
    }
    return;
  }
  try {
    await transport.sendMail(message);
  } catch (err) {
    console.error(`📧 Email to ${to} failed: ${err.message}`);
    throw new AppError(503, 'EMAIL_FAILED', 'We couldn’t send the email right now. Please try again in a minute.');
  }
}

/** Called at startup: tells you immediately whether email will actually be delivered. */
export async function checkMailer() {
  if (env.isTest) return;
  const transport = getTransport();
  if (!transport) {
    console.log('📧 Email: SMTP not configured, so emails are PRINTED in this terminal, not sent. (See SMTP_* in server/.env)');
    return;
  }
  try {
    await transport.verify();
    console.log(`📧 Email: sending via ${env.SMTP_HOST} as ${env.SMTP_USER}`);
  } catch (err) {
    const hint = /535|Username and Password not accepted|BadCredentials/i.test(err.message)
      ? 'Gmail rejected the login. Use a 16-character App Password (https://myaccount.google.com/apppasswords), not your normal password.'
      : err.message;
    console.error(`📧 Email: SMTP login FAILED. ${hint}`);
  }
}

const first = (user) => user.name.split(' ')[0];
const langOf = (user) => (user.lang === 'bn' ? 'bn' : 'en');
/** "28 Nov 2026, 10:30" in Dhaka time, in the member's language. */
const dhakaTime = (at, lang) => `${at.toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Dhaka' })} ${lang === 'bn' ? '(ঢাকার সময়)' : '(Dhaka time)'}`;

/* Every account email in English and Bangla. Each entry returns { subject, text, html-layout fields }. */
const COPY = {
  en: {
    verify: (user, url) => ({
      subject: 'Confirm your email for Neighborly',
      text: `Hi ${user.name},\n\nConfirm your email to activate your Neighborly account:\n${url}\n\nThis link expires in 24 hours.`,
      heading: `Welcome, ${first(user)}`,
      body: 'Confirm your email address to activate your account and start seeing what is happening near home. This link expires in 24 hours.',
      cta: 'Confirm email', url,
    }),
    alreadyRegistered: (user, loginUrl, resetUrl) => ({
      subject: 'Someone tried to sign up with your email',
      text: `Hi ${user.name},\n\nSomeone tried to create a Neighborly account with this email, but you already have one.\nSign in: ${loginUrl}\nForgot your password? ${resetUrl}`,
      heading: 'You already have an account',
      body: `Someone (hopefully you) tried to create a new Neighborly account with this email address. You can <a href="${escapeHtml(loginUrl)}">sign in</a> or <a href="${escapeHtml(resetUrl)}">reset your password</a>.`,
    }),
    reset: (user, url) => ({
      subject: 'Reset your Neighborly password',
      text: `Hi ${user.name},\n\nReset your password here (valid for 1 hour):\n${url}\n\nIf you didn't ask for this, ignore this email; your password won't change.`,
      heading: 'Reset your password',
      body: 'We received a request to reset your password. This link is valid for 1 hour and can be used once.',
      cta: 'Choose a new password', url,
    }),
    newSignIn: (user, { device, ip, when, url }) => ({
      subject: 'New sign-in to your Neighborly account',
      text: `Hi ${user.name},\n\nYour account was just signed in from a new device:\n${device}${ip ? ` (IP ${ip})` : ''}, ${when}\n\nIf this was you, you can ignore this email. If not, change your password and sign that device out here:\n${url}`,
      heading: 'New sign-in on a new device',
      body: `Your account was just signed in from <strong>${escapeHtml(device)}</strong>${ip ? ` (IP ${escapeHtml(ip)})` : ''}, ${escapeHtml(when)}.`,
      cta: 'Review your devices', url,
      footnote: "If this was you, there's nothing to do. If not, change your password and sign that device out.",
    }),
    passwordChanged: (user) => ({
      subject: 'Your Neighborly password was changed',
      text: `Hi ${user.name},\n\nYour password was just changed and other devices were signed out. If this wasn't you, reset your password immediately.`,
      heading: 'Your password was changed',
      body: 'Your password was just changed and all other devices were signed out.',
      footnote: "If this wasn't you, reset your password immediately and contact support.",
    }),
  },
  bn: {
    verify: (user, url) => ({
      subject: 'Neighborly-র জন্য আপনার ইমেইল নিশ্চিত করুন',
      text: `${user.name},\n\nআপনার Neighborly অ্যাকাউন্ট চালু করতে ইমেইল নিশ্চিত করুন:\n${url}\n\n২৪ ঘণ্টা পর এই লিংকের মেয়াদ শেষ হবে।`,
      heading: `স্বাগতম, ${first(user)}`,
      body: 'অ্যাকাউন্ট চালু করতে আর বাসার কাছে কী হচ্ছে দেখতে আপনার ইমেইল ঠিকানা নিশ্চিত করুন। ২৪ ঘণ্টা পর এই লিংকের মেয়াদ শেষ হবে।',
      cta: 'ইমেইল নিশ্চিত করুন', url,
    }),
    alreadyRegistered: (user, loginUrl, resetUrl) => ({
      subject: 'কেউ আপনার ইমেইল দিয়ে সাইন আপ করার চেষ্টা করেছে',
      text: `${user.name},\n\nকেউ এই ইমেইল দিয়ে নতুন Neighborly অ্যাকাউন্ট খোলার চেষ্টা করেছে, কিন্তু আপনার আগে থেকেই একটি আছে।\nসাইন ইন: ${loginUrl}\nপাসওয়ার্ড ভুলে গেছেন? ${resetUrl}`,
      heading: 'আপনার আগে থেকেই একটি অ্যাকাউন্ট আছে',
      body: `কেউ (সম্ভবত আপনি) এই ইমেইল দিয়ে নতুন Neighborly অ্যাকাউন্ট খোলার চেষ্টা করেছে। আপনি <a href="${escapeHtml(loginUrl)}">সাইন ইন</a> করতে পারেন অথবা <a href="${escapeHtml(resetUrl)}">পাসওয়ার্ড রিসেট</a> করতে পারেন।`,
    }),
    reset: (user, url) => ({
      subject: 'আপনার Neighborly পাসওয়ার্ড রিসেট করুন',
      text: `${user.name},\n\nএখানে পাসওয়ার্ড রিসেট করুন (১ ঘণ্টা কার্যকর):\n${url}\n\nআপনি এটি না চেয়ে থাকলে ইমেইলটি উপেক্ষা করুন; আপনার পাসওয়ার্ড বদলাবে না।`,
      heading: 'পাসওয়ার্ড রিসেট করুন',
      body: 'আপনার পাসওয়ার্ড রিসেটের একটি অনুরোধ পেয়েছি। লিংকটি ১ ঘণ্টা কার্যকর এবং একবারই ব্যবহার করা যাবে।',
      cta: 'নতুন পাসওয়ার্ড বেছে নিন', url,
    }),
    newSignIn: (user, { device, ip, when, url }) => ({
      subject: 'আপনার Neighborly অ্যাকাউন্টে নতুন সাইন-ইন',
      text: `${user.name},\n\nএইমাত্র একটি নতুন ডিভাইস থেকে আপনার অ্যাকাউন্টে সাইন ইন করা হয়েছে:\n${device}${ip ? ` (IP ${ip})` : ''}, ${when}\n\nএটা আপনি হলে কিছু করার দরকার নেই। না হলে পাসওয়ার্ড বদলান এবং এখান থেকে ডিভাইসটি সাইন আউট করুন:\n${url}`,
      heading: 'নতুন ডিভাইস থেকে সাইন-ইন',
      body: `এইমাত্র <strong>${escapeHtml(device)}</strong>${ip ? ` (IP ${escapeHtml(ip)})` : ''} থেকে আপনার অ্যাকাউন্টে সাইন ইন করা হয়েছে, ${escapeHtml(when)}।`,
      cta: 'আপনার ডিভাইসগুলো দেখুন', url,
      footnote: 'এটা আপনি হলে কিছু করার দরকার নেই। না হলে পাসওয়ার্ড বদলান এবং ডিভাইসটি সাইন আউট করুন।',
    }),
    passwordChanged: (user) => ({
      subject: 'আপনার Neighborly পাসওয়ার্ড বদলানো হয়েছে',
      text: `${user.name},\n\nএইমাত্র আপনার পাসওয়ার্ড বদলানো হয়েছে এবং অন্য সব ডিভাইস সাইন আউট হয়েছে। এটা আপনি না হলে এখনই পাসওয়ার্ড রিসেট করুন।`,
      heading: 'আপনার পাসওয়ার্ড বদলানো হয়েছে',
      body: 'এইমাত্র আপনার পাসওয়ার্ড বদলানো হয়েছে এবং অন্য সব ডিভাইস সাইন আউট হয়েছে।',
      footnote: 'এটা আপনি না হলে এখনই পাসওয়ার্ড রিসেট করুন এবং সাপোর্টে যোগাযোগ করুন।',
    }),
  },
};

function send(kind, user, ...args) {
  const lang = langOf(user);
  const { subject, text, ...page } = COPY[lang][kind](user, ...args);
  return sendMail({ to: user.email, subject, text, html: layout({ ...page, lang }) });
}

export const emails = {
  verify: (user, url) => send('verify', user, url),
  alreadyRegistered: (user, loginUrl, resetUrl) => send('alreadyRegistered', user, loginUrl, resetUrl),
  reset: (user, url) => send('reset', user, url),
  /** `at` is when the sign-in happened; it is shown in Dhaka time in the member's language. */
  newSignIn: (user, { device, ip, at = new Date(), url }) => send('newSignIn', user, { device, ip, when: dhakaTime(at, langOf(user)), url }),
  passwordChanged: (user) => send('passwordChanged', user),
};
