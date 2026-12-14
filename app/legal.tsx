import { useLocale, useTranslations } from "next-intl";
import { ArrowLeft } from "lucide-react";

type Section = [heading: string, ...paragraphs: string[]];
type Paper = { title: string; intro: string; sections: Section[] };
export const papers = ["about", "terms", "privacy"] as const;
export type PaperName = (typeof papers)[number];

// Text in [square brackets] must be filled in before launch.
const en: Record<PaperName, Paper> = {
  about: {
    title: "About Yakala",
    intro: "Good food should be eaten, not thrown away.",
    sections: [
      [
        "Why we're here",
        "At the end of the day, bakeries still have bread on the shelf, kitchens still have hot food ready and markets still have fruit that won't last the weekend. It's good food, and too much of it ends up in the bin.",
        "Yakala helps London's Turkish shops sell it while there's still time, and helps their neighbours eat well for less.",
      ],
      [
        "What the name means",
        "“Yakala” is Turkish for “catch it”. The deals are short, so you catch them before they're gone.",
      ],
      [
        "How it works",
        "A shop posts what's left and sets a price. You reserve it in the app, show your code in the shop and pay there. We take no commission on what you buy.",
      ],
      [
        "Work with us",
        "If you run a shop, choose “List your business” on the home page. For press, councils and community groups, write to [contact email].",
      ],
    ],
  },
  terms: {
    title: "Terms of use",
    intro:
      "These terms apply when you use Yakala as a customer or as a business.",
    sections: [
      [
        "1. Who we are",
        "Yakala is run by [company name], company number [number], [registered address]. You can reach us at [contact email].",
      ],
      [
        "2. What Yakala does",
        "Yakala is a marketplace. Shops post their own deals, and you reserve and collect from them.",
        "When you buy something, your contract is with the shop, not with Yakala. You pay the shop directly.",
      ],
      [
        "3. Reserving and collecting",
        "A reservation holds an item for the time shown in the app. If you can't make it, cancel so somebody else can have it.",
        "If you don't collect, you may get a strike. Several strikes pause your reservations for a while. The app shows your strikes and how long a pause lasts, and you can dispute a strike once.",
      ],
      [
        "4. Food safety and allergens",
        "Each business is responsible for the food it sells. That includes its safety, its description, its allergen information and its dates.",
        "Always ask the shop about allergens before you buy. If something looks wrong, don't eat it, and use “Report a problem” in the app.",
      ],
      [
        "5. Rules for businesses",
        "If you sell food, you must be registered as a food business with your local council and follow food law.",
        "You must never offer food after its use-by date. You must give correct allergen information, honest original prices and the right quantity, and honour reservations made through Yakala.",
        "You are responsible for everything your staff post.",
      ],
      [
        "6. What businesses pay",
        "Yakala starts with a free period, then costs a monthly price. The app shows both before you sign up. We take no commission. You can cancel from your billing page.",
        "You can also pay to boost a deal, which moves it up nearby results for the time shown. Customers see it marked as sponsored. If the deal has already ended when the payment arrives, we refund it.",
      ],
      [
        "7. Reviews",
        "Reviews must be honest and come from your own visit. Don't include personal details, insults or threats. We can hide reviews that break these rules.",
      ],
      [
        "8. Removing listings and accounts",
        "We can remove a listing, or suspend a business or customer, if we believe these terms or the law have been broken or somebody could be harmed. We'll give the reason unless the law stops us.",
      ],
      [
        "9. Our responsibility to you",
        "We run Yakala with reasonable care, but we can't promise it will always be available, and we don't check each item a shop sells.",
        "Nothing in these terms limits our responsibility for death or injury caused by our negligence, for fraud, or for anything else the law doesn't let us limit. Your legal rights as a consumer aren't affected.",
      ],
      [
        "10. Changes and law",
        "If we make an important change to these terms, we'll tell you in the app before it applies. The law of England and Wales applies. If you live elsewhere in the UK, you keep the rights you have there.",
      ],
    ],
  },
  privacy: {
    title: "Privacy policy",
    intro: "What we know about you, why we need it and what you can do.",
    sections: [
      [
        "1. Who is responsible",
        "[Company name], [registered address], is responsible for your data. Our registration number with the Information Commissioner's Office (ICO) is [ICO number]. Write to [contact email] with any question.",
      ],
      [
        "2. Customers",
        "We keep your email address and language, your reservations, missed pickups, reviews, stamps, rewards, followed shops, product alerts, saved searches, the limited offers you use and problem reports, and whether a friend invited you.",
        "We don't ask customers for a name or phone number.",
      ],
      [
        "3. Businesses",
        "We keep the business name, address, phone number, opening hours and logo, and the email addresses of the owner and staff. The phone number in your application is only for Yakala. A number is shown to customers only if you add one to your public profile.",
        "We also record who confirmed the use-by date on each food deal.",
        "We may prepare a profile for a shop that hasn't joined yet, using its public business details. If it's your shop, you can claim the profile or ask us to remove it.",
      ],
      [
        "4. Location",
        "If you share your location or type a postcode, your phone uses it to sort nearby deals. We save it only if you save a search or turn on alerts for flash deals nearby. Then we keep that place, to about 100 metres, until you delete the search or turn the alerts off.",
      ],
      [
        "5. Why we use it",
        "We use your data to provide the service you asked for. We also use it to prevent abuse and keep people safe, which is our legitimate interest. We send phone alerts and use your location only with your permission, and you can withdraw it at any time.",
      ],
      [
        "6. Who else is involved",
        "A shop sees what you reserved, when, and your collection code. It doesn't see your email address. Reviews appear without your name.",
        "Cloudflare hosts Yakala and sends our emails. Stripe handles business subscriptions. If you turn on phone alerts, they travel through Apple, Google, Microsoft or Mozilla, without the message itself.",
        "Postcodes are looked up with postcodes.io. Maps come from OpenStreetMap or Mapbox, and directions open in Google Maps. These services see your internet address when you use them. Google is also involved if you sign in with Google.",
        "Some of these companies may handle data outside the UK. [Safeguards to be confirmed.]",
        "We don't sell your data.",
      ],
      [
        "7. How long we keep it",
        "Sign-in codes, and the internet address that asked for them, are deleted within about three hours. Notifications are deleted after 60 days. Problem reports are deleted a year after we close them.",
        "The rest stays until you delete your account. After that, past reservations stay in shops' sales figures without your email. If your reservations were paused, a scrambled form of your email is kept until the pause ends. Our record of administrator decisions is permanent and can include an email address.",
      ],
      [
        "8. Cookies and storage",
        "We use one cookie to keep you signed in, for up to 60 days, and a ten-minute cookie if you sign in with Google. Your browser also remembers your language, area and saved deals, and a copy of your reservations so they open without a signal.",
        "We don't use advertising or tracking cookies.",
      ],
      [
        "9. Your rights",
        "You can download a copy of your data or delete your account in the app, under Account, then “Your data”. You can also ask us to correct your data, or object to how we use it.",
        "If you're not happy with our answer, you can complain to the ICO at ico.org.uk.",
      ],
    ],
  },
};
const tr: Record<PaperName, Paper> = {
  about: {
    title: "Yakala hakkında",
    intro: "İyi yemek çöpe gitmemeli, yenmeli.",
    sections: [
      [
        "Neden buradayız?",
        "Gün biterken fırınların rafında hâlâ ekmek, mutfaklarda hâlâ sıcak yemek, marketlerde hafta sonuna dayanmayacak meyveler olur. Hepsi iyi yiyeceklerdir ama çoğu çöpe gider.",
        "Yakala, Londra'daki Türk işletmelerinin bunları vakit varken satmasına, komşularının da daha ucuza iyi beslenmesine yardımcı olur.",
      ],
      [
        "Adımız nereden geliyor?",
        "Fırsatlar kısa sürelidir. Bitmeden yakalamanız için adımız Yakala.",
      ],
      [
        "Nasıl çalışır?",
        "İşletme elinde kalanları paylaşır ve fiyatını belirler. Siz uygulamadan ayırtır, işletmede kodunuzu gösterir ve orada ödersiniz. Aldıklarınızdan komisyon almayız.",
      ],
      [
        "Birlikte çalışalım",
        "İşletmeniz varsa ana sayfadaki “İşletmenizi ekleyin” bağlantısını kullanın. Basın, belediyeler ve toplum kuruluşları [iletişim e-postası] adresine yazabilir.",
      ],
    ],
  },
  terms: {
    title: "Kullanım koşulları",
    intro:
      "Yakala'yı müşteri veya işletme olarak kullandığınızda bu koşullar geçerlidir.",
    sections: [
      [
        "1. Biz kimiz?",
        "Yakala, [şirket adı] tarafından işletilir. Şirket numarası: [numara]. Adres: [kayıtlı adres]. Bize [iletişim e-postası] adresinden ulaşabilirsiniz.",
      ],
      [
        "2. Yakala ne yapar?",
        "Yakala bir pazar yeridir. İşletmeler kendi fırsatlarını paylaşır, siz de onlardan ayırtıp teslim alırsınız.",
        "Bir şey satın aldığınızda sözleşmeniz Yakala ile değil, işletme iledir. Ödemeyi doğrudan işletmeye yaparsınız.",
      ],
      [
        "3. Rezervasyon ve teslim alma",
        "Rezervasyon, ürünü uygulamada gösterilen süre boyunca sizin için ayırır. Gidemeyecekseniz başkası alabilsin diye iptal edin.",
        "Siparişinizi almazsanız ihlal alabilirsiniz. Birkaç ihlal, rezervasyonlarınızı bir süre durdurur. Uygulama ihlallerinizi ve durdurma süresini gösterir. Her ihlale bir kez itiraz edebilirsiniz.",
      ],
      [
        "4. Gıda güvenliği ve alerjenler",
        "Her işletme sattığı gıdadan sorumludur. Buna gıdanın güvenliği, tanımı, alerjen bilgileri ve tarihleri dahildir.",
        "Satın almadan önce alerjenleri mutlaka işletmeye sorun. Bir sorun fark ederseniz ürünü yemeyin ve uygulamadaki “Sorun bildir” düğmesini kullanın.",
      ],
      [
        "5. İşletmeler için kurallar",
        "Gıda satıyorsanız yerel belediyenize (council) gıda işletmesi olarak kayıtlı olmanız ve gıda mevzuatına uymanız gerekir.",
        "Son tüketim tarihi geçmiş gıdayı asla satışa sunmayın. Alerjen bilgilerini, ilk fiyatları ve miktarı doğru yazın. Yakala üzerinden yapılan rezervasyonları yerine getirin.",
        "Çalışanlarınızın paylaştığı her şeyden siz sorumlusunuz.",
      ],
      [
        "6. İşletmeler ne öder?",
        "Yakala ücretsiz bir dönemle başlar, sonrasında aylık ücret alınır. Uygulama, kaydolmadan önce ikisini de gösterir. Komisyon almayız. Aboneliğinizi faturalandırma sayfanızdan iptal edebilirsiniz.",
        "Bir fırsatı ücret karşılığında öne çıkarabilirsiniz. Fırsat, belirtilen süre boyunca yakındaki sonuçlarda üst sıraya taşınır ve müşterilere sponsorlu olarak gösterilir. Ödeme geldiğinde fırsat sona ermişse ücreti iade ederiz.",
      ],
      [
        "7. Yorumlar",
        "Yorumlar dürüst olmalı ve kendi ziyaretinize dayanmalıdır. Kişisel bilgi, hakaret veya tehdit yazmayın. Bu kurallara uymayan yorumları gizleyebiliriz.",
      ],
      [
        "8. İlanların ve hesapların kaldırılması",
        "Bu koşulların veya yasaların ihlal edildiğini ya da birinin zarar görebileceğini düşünürsek bir ilanı kaldırabilir, bir işletmenin veya müşterinin hesabını askıya alabiliriz. Yasal bir engel yoksa nedenini bildiririz.",
      ],
      [
        "9. Size karşı sorumluluğumuz",
        "Yakala'yı makul özenle işletiriz ancak her zaman erişilebilir olacağına söz veremeyiz. İşletmelerin sattığı ürünleri tek tek kontrol etmeyiz.",
        "Bu koşullardaki hiçbir şey, ihmalimizden kaynaklanan ölüm veya yaralanma, dolandırıcılık ya da yasaların sınırlamaya izin vermediği diğer durumlardaki sorumluluğumuzu sınırlamaz. Tüketici olarak yasal haklarınız saklıdır.",
      ],
      [
        "10. Değişiklikler ve geçerli hukuk",
        "Bu koşullarda önemli bir değişiklik yaparsak, yürürlüğe girmeden önce uygulamada bildiririz. İngiltere ve Galler hukuku geçerlidir. Birleşik Krallık'ın başka bir yerinde yaşıyorsanız oradaki haklarınız korunur.",
      ],
    ],
  },
  privacy: {
    title: "Gizlilik politikası",
    intro:
      "Hakkınızda ne bildiğimiz, neden gerekli olduğu ve neler yapabileceğiniz.",
    sections: [
      [
        "1. Kim sorumlu?",
        "Verilerinizden [şirket adı], [kayıtlı adres] sorumludur. Bilgi Komiserliği (ICO) kayıt numaramız: [ICO numarası]. Sorularınız için [iletişim e-postası] adresine yazın.",
      ],
      [
        "2. Müşteriler",
        "E-posta adresinizi ve dilinizi, rezervasyonlarınızı, almadığınız siparişleri, yorumlarınızı, damgalarınızı, ödüllerinizi, takip ettiğiniz işletmeleri, ürün bildirimlerinizi, kayıtlı aramalarınızı, kullandığınız sınırlı kampanyaları, sorun bildirimlerinizi ve bir arkadaşınızın sizi davet edip etmediğini saklarız.",
        "Müşterilerden ad veya telefon numarası istemeyiz.",
      ],
      [
        "3. İşletmeler",
        "İşletmenin adını, adresini, telefonunu, çalışma saatlerini ve logosunu, ayrıca işletme sahibinin ve çalışanların e-posta adreslerini saklarız. Başvurudaki telefon numarasını yalnızca Yakala görür. Müşterilere, ancak herkese açık profilinize eklerseniz bir numara gösterilir.",
        "Her gıda fırsatında son tüketim tarihini kimin onayladığını da kaydederiz.",
        "Henüz katılmamış bir işletme için herkese açık işletme bilgileriyle bir profil hazırlayabiliriz. İşletme sizinse profili sahiplenebilir veya kaldırılmasını isteyebilirsiniz.",
      ],
      [
        "4. Konum",
        "Konumunuzu paylaşır veya posta kodu yazarsanız, telefonunuz bunu yakındaki fırsatları sıralamak için kullanır. Konumunuzu yalnızca bir arama kaydederseniz veya yakındaki flaş fırsatlar için bildirim açarsanız saklarız. Bu yeri yaklaşık 100 metre hassasiyetle, aramayı silene veya bildirimi kapatana kadar tutarız.",
      ],
      [
        "5. Neden kullanıyoruz?",
        "Verilerinizi istediğiniz hizmeti sunmak için kullanırız. Kötüye kullanımı önlemek ve insanları korumak için de kullanırız; bu bizim meşru menfaatimizdir. Telefon bildirimlerini ve konumunuzu yalnızca izninizle kullanırız. İzninizi istediğiniz zaman geri alabilirsiniz.",
      ],
      [
        "6. Başka kimler dahil?",
        "İşletme neyi, ne zaman ayırttığınızı ve teslim kodunuzu görür. E-posta adresinizi görmez. Yorumlar adınız olmadan yayınlanır.",
        "Yakala, Cloudflare üzerinde barındırılır ve e-postalarımızı Cloudflare gönderir. İşletme aboneliklerini Stripe yönetir. Telefon bildirimlerini açarsanız bunlar Apple, Google, Microsoft veya Mozilla üzerinden, mesajın içeriği olmadan iletilir.",
        "Posta kodları postcodes.io ile aranır. Haritalar OpenStreetMap veya Mapbox'tan gelir, yol tarifi Google Haritalar'da açılır. Bu hizmetler, kullandığınızda internet adresinizi görür. Google ile giriş yaparsanız Google da dahil olur.",
        "Bu şirketlerden bazıları verileri Birleşik Krallık dışında işleyebilir. [Koruma önlemleri doğrulanacak.]",
        "Verilerinizi satmayız.",
      ],
      [
        "7. Ne kadar süre saklıyoruz?",
        "Giriş kodları ve kodu isteyen internet adresi yaklaşık üç saat içinde silinir. Bildirimler 60 gün sonra silinir. Sorun bildirimleri, kapatıldıktan bir yıl sonra silinir.",
        "Geri kalanı, hesabınızı silene kadar saklanır. Sonrasında geçmiş rezervasyonlar, e-postanız olmadan işletmelerin satış rakamlarında kalır. Rezervasyonlarınız durdurulmuşsa, e-postanızın şifrelenmiş bir izi bu süre bitene kadar tutulur. Yönetici kararlarının kaydı kalıcıdır ve e-posta adresi içerebilir.",
      ],
      [
        "8. Çerezler ve depolama",
        "Oturumunuzu 60 güne kadar açık tutan bir çerez, Google ile giriş yaparsanız da on dakikalık bir çerez kullanırız. Tarayıcınız ayrıca dilinizi, bölgenizi, kaydettiğiniz fırsatları ve internet yokken açılabilmesi için rezervasyonlarınızın bir kopyasını saklar.",
        "Reklam veya izleme çerezi kullanmayız.",
      ],
      [
        "9. Haklarınız",
        "Uygulamada Hesabım bölümündeki “Verileriniz” sayfasından verilerinizin bir kopyasını indirebilir veya hesabınızı silebilirsiniz. Verilerinizin düzeltilmesini isteyebilir veya kullanımına itiraz edebilirsiniz.",
        "Yanıtımızdan memnun kalmazsanız ico.org.uk adresinden ICO'ya şikâyette bulunabilirsiniz.",
      ],
    ],
  },
};

export function PaperLinks({ apart = false }: { apart?: boolean }) {
  const t = useTranslations();
  return (
    <span className="row paperLinks">
      {papers
        .filter((k) => !apart || k !== "about")
        .map((k) => (
          <a
            key={k}
            href={"#" + k}
            {...(apart ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            {t("paper_" + k)}
          </a>
        ))}
    </span>
  );
}
export default function Legal({
  name,
  back,
}: {
  name: PaperName;
  back: () => void;
}) {
  const t = useTranslations(),
    { title, intro, sections } = (useLocale() === "tr" ? tr : en)[name];
  return (
    <div className="business legal">
      <button onClick={back}>
        <ArrowLeft />
        {t("back")}
      </button>
      <h1>{title}</h1>
      {name !== "about" && <p className="notice">{t("draftPaper")}</p>}
      <p>{intro}</p>
      {sections.map(([heading, ...lines]) => (
        <section key={heading}>
          <h2>{heading}</h2>
          {lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </section>
      ))}
      <footer>
        <PaperLinks />
      </footer>
    </div>
  );
}
