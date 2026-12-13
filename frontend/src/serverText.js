import { initialLang } from './i18n'

// The account service answers in English. When the site is in Tamil, the messages a
// visitor can meet are shown in Tamil instead: the exact texts below, and the few that
// carry a number or a wait. A text not listed here stays as the server wrote it.
// (Keep in step with the messages in backend/auth.py, reports.py and usage.py.)

const EXACT = {
  // reaching the service at all (written here, not by the server)
  'The reading service cannot be reached. Check the connection and try again.': 'வாசிப்புச் சேவையை அணுக முடியவில்லை. இணைய இணைப்பைச் சரிபார்த்து மீண்டும் முயலுங்கள்.',
  'Something went wrong. Please try again.': 'ஏதோ தவறு நடந்தது. மீண்டும் முயலுங்கள்.',
  // a field the form sent is missing or the wrong shape
  'The password needs at least 8 characters.': 'கடவுச்சொல்லுக்குக் குறைந்தது 8 எழுத்துகள் தேவை.',
  'Enter the 6-digit code.': '6 இலக்கக் குறியீட்டை உள்ளிடுங்கள்.',
  'Say what looks wrong.': 'எது தவறாகத் தெரிகிறது என்று சொல்லுங்கள்.',
  'Enter your name.': 'உங்கள் பெயரை உள்ளிடுங்கள்.',
  "Enter the person's name.": 'அவரது பெயரை உள்ளிடுங்கள்.',
  'Enter a valid email address.': 'சரியான மின்னஞ்சல் முகவரியை உள்ளிடுங்கள்.',
  // signing in and accounts
  'The email or password is incorrect.': 'மின்னஞ்சல் அல்லது கடவுச்சொல் தவறு.',
  'An account with this email already exists.': 'இந்த மின்னஞ்சலுக்கு ஏற்கெனவே ஒரு கணக்கு உள்ளது.',
  'This account has been blocked by an administrator.': 'இந்தக் கணக்கு ஒரு நிர்வாகியால் முடக்கப்பட்டுள்ளது.',
  'This account has been blocked. Ask an administrator to restore it.': 'இந்தக் கணக்கு முடக்கப்பட்டுள்ளது. மீட்டெடுக்க ஒரு நிர்வாகியைக் கேளுங்கள்.',
  'That account no longer exists.': 'அந்தக் கணக்கு இப்போது இல்லை.',
  'Sign in to continue.': 'தொடர உள்நுழையுங்கள்.',
  'Your session has expired. Sign in again.': 'உங்கள் அமர்வு காலாவதியாகிவிட்டது. மீண்டும் உள்நுழையுங்கள்.',
  'That took too long. Sign in again.': 'நேரம் கடந்துவிட்டது. மீண்டும் உள்நுழையுங்கள்.',
  // passwords
  'Use at least 8 characters for the password.': 'கடவுச்சொல்லுக்குக் குறைந்தது 8 எழுத்துகள் தேவை.',
  'That password is too easy to guess. Choose a longer or less common one.': 'அந்தக் கடவுச்சொல்லை எளிதில் ஊகிக்கலாம். நீளமான அல்லது அதிகம் பயன்படாத ஒன்றைத் தேர்ந்தெடுங்கள்.',
  "Don't use your email address as the password.": 'உங்கள் மின்னஞ்சல் முகவரியைக் கடவுச்சொல்லாகப் பயன்படுத்த வேண்டாம்.',
  "Don't use your name as the password.": 'உங்கள் பெயரைக் கடவுச்சொல்லாகப் பயன்படுத்த வேண்டாம்.',
  'The new password is the same as the old one.': 'புதிய கடவுச்சொல் பழையதைப் போலவே உள்ளது.',
  'The password is not right, so the password was not changed.': 'கடவுச்சொல் சரியில்லை, எனவே கடவுச்சொல் மாற்றப்படவில்லை.',
  'The password is not right, so the account was not deleted.': 'கடவுச்சொல் சரியில்லை, எனவே கணக்கு நீக்கப்படவில்லை.',
  'The password is not right, so two-step sign-in is still on.': 'கடவுச்சொல் சரியில்லை, எனவே இரண்டு-படி உள்நுழைவு இன்னும் இயக்கத்தில் உள்ளது.',
  'Password reset by email is not set up on this server. Ask an administrator.': 'மின்னஞ்சல் வழி கடவுச்சொல் மீட்பு இந்தச் சேவையகத்தில் அமைக்கப்படவில்லை. ஒரு நிர்வாகியைக் கேளுங்கள்.',
  'This link has expired or was already used. Ask for a new one.': 'இந்த இணைப்பின் காலம் முடிந்துவிட்டது அல்லது அது ஏற்கெனவே பயன்படுத்தப்பட்டது. புதிய இணைப்பைக் கேளுங்கள்.',
  'If that email has an account here, a link to set a new password is on its way. It works for 30 minutes.': 'அந்த மின்னஞ்சலுக்கு இங்கே கணக்கு இருந்தால், புதிய கடவுச்சொல் அமைக்கும் இணைப்பு அனுப்பப்படுகிறது. அது 30 நிமிடங்கள் செல்லும்.',
  // signing in with Google
  'Google sign-in is not set up on this server.': 'Google உள்நுழைவு இந்தச் சேவையகத்தில் அமைக்கப்படவில்லை.',
  'Google could not be reached to confirm the sign-in. Please try again.': 'உள்நுழைவை உறுதிசெய்ய Google-ஐ அணுக முடியவில்லை. மீண்டும் முயலுங்கள்.',
  'Google sign-in could not be confirmed. Please try again.': 'Google உள்நுழைவை உறுதிசெய்ய முடியவில்லை. மீண்டும் முயலுங்கள்.',
  'That Google account has no confirmed email address.': 'அந்த Google கணக்கில் உறுதிசெய்யப்பட்ட மின்னஞ்சல் முகவரி இல்லை.',
  "This email's account is joined to a different Google account.": 'இந்த மின்னஞ்சலின் கணக்கு வேறொரு Google கணக்குடன் இணைக்கப்பட்டுள்ளது.',
  'That is not the Google account joined to this account, so the password was not changed.': 'இது இந்தக் கணக்குடன் இணைந்த Google கணக்கு அல்ல, எனவே கடவுச்சொல் மாற்றப்படவில்லை.',
  'That Google confirmation is too old, so the password was not changed. Confirm with Google again.': 'அந்த Google உறுதிப்படுத்தல் பழையது, எனவே கடவுச்சொல் மாற்றப்படவில்லை. மீண்டும் Google மூலம் உறுதிசெய்யுங்கள்.',
  'This account has no password yet, so the password was not changed. Confirm with Google instead.': 'இந்தக் கணக்கிற்கு இன்னும் கடவுச்சொல் இல்லை, எனவே கடவுச்சொல் மாற்றப்படவில்லை. அதற்குப் பதிலாக Google மூலம் உறுதிசெய்யுங்கள்.',
  'That is not the Google account joined to this account, so the account was not deleted.': 'இது இந்தக் கணக்குடன் இணைந்த Google கணக்கு அல்ல, எனவே கணக்கு நீக்கப்படவில்லை.',
  'That Google confirmation is too old, so the account was not deleted. Confirm with Google again.': 'அந்த Google உறுதிப்படுத்தல் பழையது, எனவே கணக்கு நீக்கப்படவில்லை. மீண்டும் Google மூலம் உறுதிசெய்யுங்கள்.',
  'This account has no password yet, so the account was not deleted. Confirm with Google instead.': 'இந்தக் கணக்கிற்கு இன்னும் கடவுச்சொல் இல்லை, எனவே கணக்கு நீக்கப்படவில்லை. அதற்குப் பதிலாக Google மூலம் உறுதிசெய்யுங்கள்.',
  'That is not the Google account joined to this account, so two-step sign-in is still on.': 'இது இந்தக் கணக்குடன் இணைந்த Google கணக்கு அல்ல, எனவே இரண்டு-படி உள்நுழைவு இன்னும் இயக்கத்தில் உள்ளது.',
  'That Google confirmation is too old, so two-step sign-in is still on. Confirm with Google again.': 'அந்த Google உறுதிப்படுத்தல் பழையது, எனவே இரண்டு-படி உள்நுழைவு இன்னும் இயக்கத்தில் உள்ளது. மீண்டும் Google மூலம் உறுதிசெய்யுங்கள்.',
  'This account has no password yet, so two-step sign-in is still on. Confirm with Google instead.': 'இந்தக் கணக்கிற்கு இன்னும் கடவுச்சொல் இல்லை, எனவே இரண்டு-படி உள்நுழைவு இன்னும் இயக்கத்தில் உள்ளது. அதற்குப் பதிலாக Google மூலம் உறுதிசெய்யுங்கள்.',
  // two-step sign-in
  'That code is not right.': 'அந்தக் குறியீடு சரியில்லை.',
  'That code is not right. Try the newest code in the app.': 'அந்தக் குறியீடு சரியில்லை. செயலியில் உள்ள புதிய குறியீட்டை முயலுங்கள்.',
  "That code is not right. Check the phone's clock and try the newest code.": 'அந்தக் குறியீடு சரியில்லை. கைபேசியின் நேரத்தைச் சரிபார்த்து, புதிய குறியீட்டை முயலுங்கள்.',
  'That code is not right. Check the phone’s clock and try the newest code.': 'அந்தக் குறியீடு சரியில்லை. கைபேசியின் நேரத்தைச் சரிபார்த்து, புதிய குறியீட்டை முயலுங்கள்.',
  'Start the setup again.': 'அமைப்பை மீண்டும் தொடங்குங்கள்.',
  'Two-step sign-in is already on.': 'இரண்டு-படி உள்நுழைவு ஏற்கெனவே இயக்கத்தில் உள்ளது.',
  'Turn off your own two-step sign-in from your account.': 'உங்கள் இரண்டு-படி உள்நுழைவை உங்கள் கணக்குப் பக்கத்திலிருந்து நிறுத்துங்கள்.',
  "Only the owner can turn off the owner's two-step sign-in.": 'உரிமையாளரின் இரண்டு-படி உள்நுழைவை உரிமையாளர் மட்டுமே நிறுத்த முடியும்.',
  // readings and reports
  'That reading is no longer in your account.': 'அந்த வாசிப்பு இப்போது உங்கள் கணக்கில் இல்லை.',
  'That report no longer exists.': 'அந்தப் புகார் இப்போது இல்லை.',
  'This reading is no longer under way.': 'இந்த வாசிப்பு இப்போது நடைபெறவில்லை.',
  'No photo is kept with this reading.': 'இந்த வாசிப்புடன் படம் எதுவும் வைக்கப்படவில்லை.',
  // administrators
  'This action needs an administrator account.': 'இந்தச் செயலுக்கு நிர்வாகி கணக்கு தேவை.',
  'At least one active administrator must remain.': 'குறைந்தது ஒரு செயலில் உள்ள நிர்வாகி இருக்க வேண்டும்.',
  'You are the only active administrator. Make someone else an administrator first.': 'செயலில் உள்ள நிர்வாகி நீங்கள் மட்டுமே. முதலில் வேறொருவரை நிர்வாகி ஆக்குங்கள்.',
  "Only the owner can change the owner's password.": 'உரிமையாளரின் கடவுச்சொல்லை உரிமையாளர் மட்டுமே மாற்ற முடியும்.',
  "This is the owner's account, set in the server's configuration, so it can't be deleted here.": 'இது சேவையக அமைப்பில் குறிக்கப்பட்ட உரிமையாளரின் கணக்கு; இதை இங்கே நீக்க முடியாது.',
  "This is the owner's account, set in the server's configuration. It always stays an active administrator.": 'இது சேவையக அமைப்பில் குறிக்கப்பட்ட உரிமையாளரின் கணக்கு. இது எப்போதும் செயலில் உள்ள நிர்வாகியாகவே இருக்கும்.',
  "You can't change the access of your own account. Ask another administrator.": 'உங்கள் சொந்தக் கணக்கின் அணுகலை நீங்களே மாற்ற முடியாது. வேறொரு நிர்வாகியைக் கேளுங்கள்.',
  "You can't delete your own account. Ask another administrator.": 'உங்கள் சொந்தக் கணக்கை இங்கிருந்து நீக்க முடியாது. வேறொரு நிர்வாகியைக் கேளுங்கள்.',
  'Nothing to change.': 'மாற்ற எதுவும் இல்லை.',
}

// "12 minutes" / "40 seconds", as the server writes a wait
const when = w => w.replace(/^(\d+) minutes?$/, '$1 நிமிடங்கள்').replace(/^(\d+) seconds?$/, '$1 விநாடிகள்')

const PATTERNS = [
  [/^Too many sign-in attempts\. Please wait (.+) and try again\.$/, w => `உள்நுழைவு முயற்சிகள் அதிகம். ${when(w)} காத்திருந்து மீண்டும் முயலுங்கள்.`],
  [/^Too many wrong passwords\. Please wait (.+) and try again\.$/, w => `தவறான கடவுச்சொற்கள் அதிகம். ${when(w)} காத்திருந்து மீண்டும் முயலுங்கள்.`],
  [/^Too many wrong codes\. Please wait (.+) and try again\.$/, w => `தவறான குறியீடுகள் அதிகம். ${when(w)} காத்திருந்து மீண்டும் முயலுங்கள்.`],
  [/^Too many reset requests\. Please wait (.+) and try again\.$/, w => `மீட்புக் கோரிக்கைகள் அதிகம். ${when(w)} காத்திருந்து மீண்டும் முயலுங்கள்.`],
  [/^Too many new accounts from this network\. Please try again in (.+)\.$/, w => `இந்த இணையத்திலிருந்து பல புதிய கணக்குகள் உருவாகியுள்ளன. ${when(w)} கழித்து மீண்டும் முயலுங்கள்.`],
  [/^You have read (\d+) inscriptions today, the most for one day\. You can read more tomorrow\.$/, n => `இன்று ${n} கல்வெட்டுகளைப் படித்துவிட்டீர்கள்; ஒரு நாளுக்கான அதிகபட்சம் இது. நாளை மீண்டும் படிக்கலாம்.`],
  [/^You have had (\d+) translations today, the most for one day\. The letters are still read; translations start again tomorrow\.$/, n => `இன்று ${n} மொழிபெயர்ப்புகளைப் பெற்றுவிட்டீர்கள்; ஒரு நாளுக்கான அதிகபட்சம் இது. எழுத்துகள் தொடர்ந்து படிக்கப்படும்; மொழிபெயர்ப்பு நாளை மீண்டும் தொடங்கும்.`],
  [/^You have sent (\d+) reports today\. Thank you! You can send more tomorrow\.$/, n => `இன்று ${n} புகார்களை அனுப்பியுள்ளீர்கள். நன்றி! நாளை மேலும் அனுப்பலாம்.`],
  [/^You have (\d+) readings under way\. When one has finished, start the next\.$/, n => `உங்கள் ${n} வாசிப்புகள் நடைபெறுகின்றன. ஒன்று முடிந்ததும் அடுத்ததைத் தொடங்குங்கள்.`],
]

// The Tamil for a server message, or null when it is not one of the known ones.
export function tamilFor(en) {
  if (!en) return null
  if (EXACT[en]) return EXACT[en]
  for (const [re, make] of PATTERNS) {
    const m = en.match(re)
    if (m) return make(m[1])
  }
  return null
}

// A server message in the site's present language.
export const serverText = en => (initialLang() === 'ta' && tamilFor(en)) || en
