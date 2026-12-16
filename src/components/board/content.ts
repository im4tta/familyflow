/**
 * Parenting content for the Family Board: masterclasses, wisdom quotes, daily
 * tips and affirmations, bilingual. Masterclasses 6 to 8 follow the
 * Cambodian parenting book ឱពុកម្តាយល្អពិត របស់កូន ("Real Good Parents of Children") by ស៊ាន វ៉ិត (Sean Vit).
 */

export interface Masterclass {
  id: string;
  titleKh: string;
  titleEn: string;
  durationKh: string;
  durationEn: string;
  descriptionKh: string;
  descriptionEn: string;
  contentKh: string;
  contentEn: string;
  iconName: string;
}

interface WisdomQuote {
  id: string;
  textKh: string;
  textEn: string;
  authorKh: string;
  authorEn: string;
}

export const MASTERCLASSES: Masterclass[] = [
  {
    id: 'mc_1',
    titleKh: 'ក្ដីល្អលើសពីភារកិច្ច៖ ហេតុអ្វីការកសាងគុណធម៌សំខាន់ជាងការបង្ខំឱ្យធ្វើការងារផ្ទះ',
    titleEn: 'Virtue Beyond Tasks: Why Character Trumps Automated Compliance',
    durationKh: 'រយៈពេល៖ ៥ នាទី',
    durationEn: 'Duration: 5 Minutes',
    descriptionKh: 'ស្វែងយល់ពីវិធីសាស្ត្រក្នុងការបណ្តុះស្មារតីទទួលខុសត្រូវចេញពីខាងក្នុង ជាជាងការធ្វើកិច្ចការព្រោះតែចង់បានប្រាក់រង្វាន់។',
    descriptionEn: 'Deconstruct the transactional chore model. Learn how to cultivate intrinsic family contribution (P) over shallow obedience.',
    iconName: 'Sparkles',
    contentKh: `ការអប់រំកូនតាមបែបបុរាណ ជារឿយៗពឹងផ្អែកលើការបញ្ជា និងការដាក់វិន័យតឹងរឹង។ នៅក្នុងយុគសម័យថ្មីនេះ ការប្រើប្រាស់គំរូ "ក្រុមប្រឹក្សាភិបាលគ្រួសារ (Family Board)" នឹងជួយកូនរបស់អ្នកឱ្យយល់ច្បាស់ពីតម្លៃពិតប្រាកដនៃការរួមចំណែកក្នុងគ្រួសារ។

គោលការណ៍គ្រឹះទាំង៣៖
១. កុំភ្ជាប់រាល់ការងារផ្ទះទាំងអស់ទៅនឹងលុយកាក់៖ កូនៗត្រូវយល់ថា ការជួយសម្អាតផ្ទះ ឬលាងចាន ជាកាតព្វកិច្ចរបស់សមាជិកគ្រួសារ (Role Jobs) មិនមែនជាការងារស៊ីឈ្នួលឡើយ។
២. ផ្តល់តម្លៃខ្ពស់លើ "អំពើល្អស្ម័គ្រចិត្ត" (Merit Jobs)៖ ពេលកូនចេះជួយប្អូន ឬនិយាយការពិតដោយមិនចាំបាច់មានអ្នកប្រាប់ នោះហើយជាពេលដែលគុណធម៌ពិតប្រាកដត្រូវបានបង្កើតឡើង។
៣. ប្រើប្រាស់ការសរសើរចំគោលដៅ៖ ជំនួសឱ្យការសរសើរថាកូន "ពូកែណាស់" គួរនិយាយថា "ម៉ាក់មានមោទនភាពដែលកូនមានភាពស្មោះត្រង់ និងចេះគិតគូរពីអ្នកដទៃ"។`,
    contentEn: `Traditional parenting often relies on command-and-control mechanics. In this new era, the Family Board model empowers children to understand the intrinsic value of contribution.

3 Core Principles:
1. Do not monetize routine chores: Kids must learn that helping with household tasks (Role Jobs) is a duty of citizenship, not a job for hire.
2. Elevate spontaneous character moments (Merit Jobs): When a child helps their sibling or tells the truth without prompt, that is when true integrity is forged.
3. Use precise, targeted praise: Instead of generic "good job," say "I am proud of your honesty and the way you cared for your sibling."`,
  },
  {
    id: 'mc_2',
    titleKh: 'ការប្រជុំគ្រួសារប្រចាំសប្តាហ៍៖ របៀបដឹកនាំដោយភាពជាគ្រូបង្វឹកមិនមែនជាអ្នកផ្តាច់ការ',
    titleEn: 'The Weekly Family Meeting: Leading as a Coach, Not a Dictator',
    durationKh: 'រយៈពេល៖ ៦ នាទី',
    durationEn: 'Duration: 6 Minutes',
    descriptionKh: 'សេចក្តីណែនាំលម្អិតអំពីរបៀបរៀបចំការប្រជុំគ្រួសាររៀងរាល់ថ្ងៃអាទិត្យ ឱ្យក្លាយជាវេទិកាពិភាក្សាប្រកបដោយភាពស្និទ្ធស្នាល និងស្ថាបនា។',
    descriptionEn: 'A practical framework for the 15-minute Sunday boardroom meeting that children will look forward to.',
    iconName: 'Calendar',
    contentKh: `ការប្រជុំគ្រួសារប្រចាំសប្តាហ៍ (Weekly Family Meeting) ជាបេះដូងនៃប្រព័ន្ធផ្ទាំងគ្រួសារ។ វាជាពេលវេលាដែលឪពុកម្តាយផ្លាស់ប្តូរតួនាទីពី "អ្នកបញ្ជា" មកជា "អ្នកគាំទ្រ និងជាអ្នកប្រឹក្សា"។

របៀបវារៈ ៤ ជំហាន (១៥ នាទី)៖
១. ជំហានអបអរសាទរ (៣ នាទី)៖ ក្រុមប្រឹក្សាភិបាល (ឪពុកម្តាយ) បើកការប្រជុំដោយការកោតសរសើរចំណុចលេចធ្លោបំផុតរបស់កូនក្នុងសប្តាហ៍នេះ។
២. ជំហានពិនិត្យបញ្ជីពិន្ទុ (៤ នាទី)៖ CEO វ័យក្មេងបង្ហាញលទ្ធផល ភារកិច្ចគ្រួសារ និងរក្សាសន្ទុះភាពទៀងទាត់ (Streak)។
៣. ជំហានពិភាក្សាបើកចំហ (៥ នាទី)៖ សួរសំណួរពីរ៖ "តើអ្វីខ្លះដែលដំណើរការល្អក្នុងសប្តាហ៍នេះ?" និង "តើមានអ្វីពិបាកខ្លះ ហើយម៉ាក់ប៉ាអាចជួយកូនដោយរបៀបណា?"
៤. ជំហានទូទាត់ និងអនុម័ត (៣ នាទី)៖ អនុម័តការបើកពិន្ទុ និងការប្តូររង្វាន់ផ្សេងៗសម្រាប់សប្តាហ៍ក្រោយ។`,
    contentEn: `The Weekly Family Meeting is the operational anchor of the Family Board system. It is when parents transition from managers into executive coaches.

The 4-Step Agenda (15 Minutes):
1. The Celebration Segment (3 mins): The Board opens by highlighting the child's top performance area on their growth chart.
2. The Ledger Audit (4 mins): The junior CEO presents their completed tasks and maintains their consistency streaks.
3. The Open discussion (5 mins): Ask two powerful questions: "What went well this week?" and "What was hard, and how can the Board help you?"
4. Liquidity & Verification (3 mins): Finalize points, approve requested rewards, and authorize goals for next week.`,
  },
  {
    id: 'mc_3',
    titleKh: 'ការយល់ដឹងពីគុណធម៌៖ ការកត់សម្គាល់ និងការផ្តល់ពិន្ទុលើអំពើល្អរបស់កូន',
    titleEn: 'Recognizing the Unseen: Spotting and Rewarding Character',
    durationKh: 'រយៈពេល៖ ៤ នាទី',
    durationEn: 'Duration: 4 Minutes',
    descriptionKh: 'រៀនពីវិធីសង្កេត និងចាប់យកឱកាសមាសដើម្បីផ្តល់ពិន្ទុ និងការលើកទឹកចិត្តដល់កូន ពេលពួកគេបង្ហាញអាកប្បកិរិយាល្អដោយស្វ័យប្រវត្ត។',
    descriptionEn: 'Shift focus from mistakes to capturing silent, virtuous behaviors that usually go unnoticed.',
    iconName: 'Search',
    contentKh: `ជាធម្មតា ឪពុកម្តាយងាយនឹងចាប់កំហុសកូនជាងការមើលឃើញអំពើល្អរបស់ពួកគេ។ ការផ្លាស់ប្តូរទម្លាប់នេះ នឹងបង្កើតបរិយាកាសវិជ្ជមានដ៏ធំធេងក្នុងផ្ទះ។

វិធីសង្កេត៖
- មើលសកម្មភាពដែលកើតឡើងដោយឯកឯង៖ ឧទាហរណ៍ កូនយកចិត្តទុកដាក់បត់ស្បែកជើងដោយខ្លួនឯង ឬជួយកាន់ឥវ៉ាន់ម៉ាក់ដោយគ្មានការបញ្ជា។
- ចាប់យកគុណតម្លៃ "ការដឹងគុណ" និង "ការគោរព"៖ នៅពេលកូនចេះ សំពះសួរនាំចាស់ទុំ ឬនិយាយពាក្យ "អរគុណ" ទៅកាន់អ្នកជួយការងារផ្ទះ។
- ចារឹកឈ្មោះអំពើល្អនោះភ្លាមៗ៖ បញ្ចូលកំណត់ត្រា "អំពើល្អ (Merit Jobs)" ទៅក្នុងកម្មវិធីភ្លាមៗ ដើម្បីឱ្យកូនដឹងថារាល់ទង្វើល្អរបស់ពួកគេតែងតែត្រូវបានកត់សម្គាល់ និងមានតម្លៃ។`,
    contentEn: `Naturally, parents are highly primed to spot mistakes. Rewiring this focus toward capturing unseen good deeds builds an atmosphere of positive reinforcement and trust.

Observation Guidelines:
- Look for spontaneous behaviors: e.g., child arranging shoes correctly or holding grocery bags for mom without prompting.
- Highlight "Respect" and "Gratitude" metrics: When they salute (Sampeah) elders or speak polite Khmer pronouns and say "Thank you".
- Log immediately: Add a custom Merit Job entry to the child’s ledger so they feel that their silent, positive contributions are witnessed and celebrated.`,
  },
  {
    id: 'mc_4',
    titleKh: 'ការចិញ្ចឹមកូនក្នុងយុគសម័យឌីជីថល៖ ការរក្សាសមតុល្យរវាងបច្ចេកវិទ្យានិងគុណតម្លៃខ្មែរ',
    titleEn: 'Digital Parenting in Cambodia: Balancing Technology & Heritage',
    durationKh: 'រយៈពេល៖ ៧ នាទី',
    durationEn: 'Duration: 7 Minutes',
    descriptionKh: 'ដោះស្រាយក្តីបារម្ភរបស់មាតាបិតាជុំវិញការប្រើប្រាស់ទូរស័ព្ទ និងវិធីសាស្ត្ររួមបញ្ចូលគ្នារវាងបច្ចេកវិទ្យានិងទំនៀមទម្លាប់ល្អរបស់ខ្មែរ។',
    descriptionEn: 'Practical guidance for urban Cambodian families managing screens, game limits, and traditional values.',
    iconName: 'Smartphone',
    contentKh: `យុគសម័យឌីជីថលនាំមកនូវឱកាស និងបញ្ហាប្រឈមជាច្រើន។ ជំនួសឱ្យការហាមឃាត់ទាំងស្រុង យើងត្រូវបង្រៀនកូនឱ្យក្លាយជា "អ្នកគ្រប់គ្រងបច្ចេកវិទ្យា" មិនមែនជា "ទាសករនៃបច្ចេកវិទ្យា" ឡើយ។

យុទ្ធសាស្ត្រគន្លឹះ៖
១. ប្រើប្រាស់ "ពេលវេលាអេក្រង់" ជាសិទ្ធិពិសេស (Privilege)៖ ម៉ោងលេងទូរស័ព្ទត្រូវតែប្តូរមកវិញដោយការខិតខំប្រឹងប្រែង តាមរយៈការសន្ំពិន្ទុទម្លាប់ល្អ (H) ឬ ចំណេះដឹង (K)។
២. បង្កើតតំបន់គ្មានបច្ចេកវិទ្យាក្នុងផ្ទះ៖ ឧទាហរណ៍ តុអាហារជាកន្លែងដែលគ្មានវត្តមានទូរស័ព្ទ ដើម្បីរក្សាការជជែកពិភាក្សានៅក្នុងគ្រួសារ។
៣. រក្សាទំនៀមទម្លាប់សំពះ និងសួរសុខទុក្ខ៖ ទោះបីជាកូនលេងហ្គេម ឬរៀនអនឡាញ ពេលចាស់ទុំអញ្ជើញមកដល់ ត្រូវតែផ្អាកការងារមកសំពះស្វាគមន៍ដោយការគោរព។`,
    contentEn: `The digital age brings vast resources but heavy challenges. Instead of total bans, teach children to be masters of technology, not its slaves.

Key Strategies:
1. Treat screen-time as a high-value privilege: Screen hours are earned via consistent habits (H) and intellectual advancement (K) milestones.
2. Establish tech-free zones: The dinner table is completely sacred; zero devices allowed to preserve active human interaction.
3. Keep physical etiquette active: Even if busy with remote learning or creative software, the child must immediately pause to offer the Sampeah to visiting elders.`,
  },
  {
    id: 'mc_5',
    titleKh: 'ពីវិន័យស្ដីបន្ទោសទៅជាការទទួលខុសត្រូវ៖ ទស្សនវិជ្ជាថ្មីនៃការអប់រំកូនខ្មែរ',
    titleEn: 'From Scolding to Ownership: The New Khmer Child-Rearing Philosophy',
    durationKh: 'រយៈពេល៖ ៥ នាទី',
    durationEn: 'Duration: 5 Minutes',
    descriptionKh: 'កាត់បន្ថយការស្តីបន្ទោស និងការស្រែកគំហកមកជាការបង្កើតព្រំដែនច្បាស់លាស់ និងការជួយឱ្យកូនចេះកែលម្អកំហុសដោយខ្លួនឯង។',
    descriptionEn: 'Transition from verbal friction and nagging to structured boundaries and self-correcting autonomy.',
    iconName: 'Shield',
    contentKh: `ការស្រែកគំហក ឬការវាយប្រដៅ មិនអាចបង្កើតទម្លាប់ល្អយូរអង្វែងបានឡើយ វាគ្រាន់តែបង្កើតការភ័យខ្លាចប៉ុណ្ណោះ។ ប្រព័ន្ធផ្ទាំងគ្រួសារ ជួយផ្លាស់ប្តូរវិន័យពី "ការដាក់ទោស" ទៅជា "ការចាត់ចែងផលវិបាក"។

ជំហានគន្លឹះ៖
១. កុំដកពិន្ទុដែលរកបានរួច៖ (ច្បាប់គ្មានការដាក់ទណ្ឌកម្មពិន្ទុដក) បើកូនធ្វើខុស ឬបំបែកទម្លាប់ (Streak Broken) គឺគ្រាន់តែរាប់ថយក្រោយទៅសូន្យវិញ មិនមែនដកពិន្ទុដែលមានស្រាប់ឡើយ ដើម្បីកុំឱ្យកូនបាក់ទឹកចិត្ត។
២. ទុកឱ្យកូនប្រឈមមុខនឹងផលវិបាកធម្មជាតិ៖ បើមិនរៀបចំកាតាបសិក្សាខ្លួនឯងទេ គឺត្រូវទទួលខុសត្រូវខ្លួនឯងនៅសាលា។
៣. ផ្លាស់ប្តូរការស្តីបន្ទោសទៅជាសេចក្តីសម្រេចរបស់ "ក្រុមប្រឹក្សាភិបាល"៖ បើកូនមិនគោរពព្រំដែន យើងគ្រាន់តែផ្អាកសិទ្ធិពិសេសខ្លះជាបណ្តោះអាសន្ន ដោយផ្អែកលើការសម្រេចរួមរបស់គ្រួសារ។`,
    contentEn: `Screaming or corporal punishment fails to cultivate long-term positive character; it only generates deep-seated fear. The Family Board system transitions discipline from punitive to natural consequences.

Key Guidelines:
1. The Non-Negative Mandate: Never deduct points. If a streak is broken, the counter resets back to zero, but points are not seized. This avoids discouraging the child.
2. Let natural consequences take place: If they fail to pack their schoolbag, they deal with school consequences, not home nagging.
3. Reframe correction as a "Board of Directors" decision: When boundaries are crossed, certain privileges are suspended objectively based on the Family Constitution.`,
  },
  {
    id: 'mc_6',
    titleKh: 'ឪពុកម្តាយជាព្រះរស់៖ អត្ថន័យដ៏ជ្រាលជ្រៅនៃការជា "ព្រះ" សម្រាប់កូនៗ',
    titleEn: 'Parents as Living Gods: The Deep Spiritual Duty of the Household',
    durationKh: 'រយៈពេល៖ ៨ នាទី',
    durationEn: 'Duration: 8 Minutes',
    descriptionKh: 'ស្វែងយល់ពីមូលហេតុដែលឪពុកម្តាយត្រូវបានចាត់ទុកជា "ព្រះរស់" ឬ "ព្រះព្រហ្ម" ប្រចាំផ្ទះ និងរបៀបអនុវត្តតួនាទីជាអ្នកផ្តល់ជីវិត និងអាណាព្យាបាលដ៏ឧត្តុង្គឧត្តម។',
    descriptionEn:
      'Deconstruct why parents are spiritually termed the "Living Gods" (Preah Ros) or "Brahma" of their children, and how to practice this majestic mantle.',
    iconName: 'Smile',
    contentKh: `នៅក្នុងទស្សនវិជ្ជាខ្មែរ និងព្រះពុទ្ធសាសនា ឪពុកម្តាយត្រូវបានហៅថាជា "ព្រះរស់" ឬ "ព្រះអរហន្ត" របស់កូនៗ។ នេះមិនមែនគ្រាន់តែជាការលើកតម្កើងប៉ុណ្ណោះទេ ប៉ុន្តែជាការចង្អុលបង្ហាញពីទំនួលខុសត្រូវដ៏ធំធេង និងការលះបង់ដ៏បរិសុទ្ធ។

តួនាទីទាំង ៣ នៃការជា "ព្រះរស់" របស់កូន៖
១. ព្រះបង្កើត (The Creator Deity): ឪពុកម្តាយមិនត្រឹមតែផ្តល់កំណើតរូបកាយប៉ុណ្ណោះទេ ប៉ុន្តែជាអ្នករៀបចំគ្រឹះនៃជោគវាសនា ស្មារតី និងនិស្ស័យរបស់កូនតាំងពីថ្ងៃចាប់កំណើត។
២. ព្រះចិញ្ចឹម (The Nurturer Deity): ការបីបាច់ថែរក្សា ការពារ និងផ្គត់ផ្គង់ដោយឥតលក្ខខណ្ឌ រយៈពេលយ៉ាងតិច ១៨ឆ្នាំ។ នេះជាការលះបង់ "ឈាមស្រស់" (ទឹកដោះ) "សាច់ស្រស់" (កម្លាំងញើសឈាម) និង "ពាក្យពេចន៍ទូន្មានដ៏ថ្លៃថ្នូរ" ដើម្បីភាពចម្រើនរបស់កូន។
៣. ព្រះជួយ (The Helper Deity): ការជួយឱ្យកូនរស់នៅប្រកបដោយភាពថ្លៃថ្នូរ សុភមង្គល និងចេះបំពេញកាតព្វកិច្ចល្អក្នុងសង្គម។

គន្លឹះអនុវត្ត៖ ក្នុងនាមជា "ព្រះរស់" យើងត្រូវតែបង្ហាញក្តីស្រឡាញ់ដែលគ្មានលក្ខខណ្ឌ (Unconditional Love) និងជាគំរូដ៏ល្អបំផុតសម្រាប់កូន ព្រោះរាល់សកម្មភាព និងពាក្យពេចន៍របស់យើង គឺជាកញ្ចក់ឆ្លុះបញ្ចាំងអនាគតរបស់កូន។`,
    contentEn: `In Khmer heritage and Buddhist philosophy, parents are honored as "Preah Ros" (Living Gods) or the "Arahants" of their household. This is not just a honorary title, but a deep spiritual declaration of parental sacrifice, responsibility, and pure intentions.

The 3 Pillars of the "Living God" Mantle:
1. The Creator (Preah Begaut): Parents do not just pass down physical DNA; they shape the child's psychological blueprint, character tendencies, and worldview from day one.
2. The Nurturer (Preah Chincheum): Guiding, shielding, and supporting unconditionally for at least 18 years. Parents literally sacrifice their "fresh blood" (breastmilk), "fresh flesh" (sweat and physical labor), and "fresh breath" (words of guidance).
3. The Helper (Preah Chuoy): Helping the child navigate society with high dignity, social intelligence, and vocational success.

Actionable Tip: To carry this mantle, parents must offer unconditional love, free from emotional transaction. Your habits, responses, and self-discipline form the physical environment from which your children map their future.`,
  },
  {
    id: 'mc_7',
    titleKh: 'ព្រហ្មវិហារធម៌ទាំង ៤៖ សសរទ្រូងនៃសុភមង្គលគ្រួសារ និងសមភាពក្នុងផ្ទះ',
    titleEn: 'The 4 Brahma-viharas: Pillars of Family Harmony and Sibling Equanimity',
    durationKh: 'រយៈពេល៖ ៩ នាទី',
    durationEn: 'Duration: 9 Minutes',
    descriptionKh: 'ការអនុវត្តជាក់ស្តែងនូវធម៌ដ៏ប្រសើរទាំង៤ (មេត្តា ករុណា មុទិតា ឧបេក្ខា) ដើម្បីគ្រប់គ្រងទំនាក់ទំនងក្នុងគ្រួសារ និងការលុបបំបាត់ការរើសអើងរវាងកូនៗ។',
    descriptionEn: 'Apply the four sublime states of mind (Metta, Karuna, Mudita, Upekkha) to cultivate parent-child bonding and sibling fairness.',
    iconName: 'Trophy',
    contentKh: `ព្រហ្មវិហារធម៌ ជាទ្រឹស្តីដ៏ពិសិដ្ឋនៃការរស់នៅជុំគ្នាប្រកបដោយមេត្តាធម៌។ សម្រាប់ឪពុកម្តាយ វាគឺជាអាវុធដ៏មានឥទ្ធិពលបំផុតក្នុងការសាងសង់បរិយាកាសគ្រួសារដ៏មានកក់ក្តៅ និងយុត្តិធម៌។

ការអនុវត្តធម៌ទាំង ៤ ក្នុងផ្ទះ៖
១. មេត្តា (Loving-kindness): ក្តីប្រាថ្នាចង់ឱ្យកូនមានសេចក្តីសុខ និងរីកចម្រើន។ បង្ហាញតាមរយៈការនិយាយពាក្យទន់ភ្លន់ និងការផ្ដល់សុវត្ថិភាពផ្លូវចិត្ត។
២. ករុណា (Compassion): ក្តីអាណិតអាសូរ និងការចង់ជួយកូនឱ្យរួចផុតពីការលំបាក។ ពេលកូនជួបបញ្ហា ជំនួសឱ្យការស្តីបន្ទោស ត្រូវជួយណែនាំ ដោះស្រាយ និងផ្តល់ការលើកទឹកចិត្ត។
៣. មុទិតា (Sympathetic Joy): ការអបអរសាទរ និងមានចិត្តត្រេកអរចំពោះភាពជោគជ័យរបស់កូន។ ពេលកូនសម្រេចបានកិច្ចការល្អ ឬដោះសោសមិទ្ធផល (Badges) ត្រូវអបអរដោយស្មោះស្ម័គ្រ គ្មានការប្រៀបធៀបបង្អាប់។
៤. ឧបេក្ខា (Equanimity/Fairness): ការរក្សាចិត្តជាកណ្តាល យុត្តិធម៌ គ្មានលំអៀង (អគតិ)។ នេះជាចំណុចសំខាន់បំផុត ដើម្បីកុំឱ្យមានការប្រកាន់ "កូនស្រឡាញ់ កូនស្អប់" ឬបង្កើតការច្រណែនគ្នារវាងបងប្អូន (Sibling Rivalry)។

គន្លឹះអនុវត្ត៖ ប្រើប្រាស់ "យុត្តិធម៌ក្រុមប្រឹក្សាភិបាល" ក្នុងការផ្តល់ពិន្ទុ និងការប្តូររង្វាន់។ កូនម្នាក់ៗត្រូវតែទទួលបានការគោរព និងឱកាសសន្សំពិន្ទុស្មើៗគ្នា ដោយគ្មានការរើសអើងលើសកម្មភាពរបស់ពួកគេឡើយ។`,
    contentEn: `The Brahma-vihara provides the ultimate guidelines for peaceful communal living. For a parent, it serves as the foundational architecture to build a secure, warm, and highly equitable home climate.

The 4 Sublime Qualities of Mind:
1. Metta (Loving-Kindness): The active wishing of happiness, health, and holistic growth to your children. Expressed through gentle language and high emotional safety.
2. Karuna (Compassion): Active empathy to relieve their suffering. When they fail or display emotional outbursts, seek to understand, co-regulate, and guide them rather than scolding.
3. Mudita (Sympathetic Joy): Sincerely celebrating their achievements. When they log a hard-earned habit streak or unlock a milestone badge, rejoice in their effort without toxic comparisons to siblings.
4. Upekkha (Equanimity): Remaining steady, objective, and perfectly fair. This is the ultimate barrier against parental favoritism, preventing the toxic sibling rivalry that tears households apart.

Actionable Tip: Ensure that the Family Ledger operates on absolute Upekkha (fairness). Treat all children as unique individuals with equal rights to accumulate points and request rewards based on transparent criteria.`,
  },
  {
    id: 'mc_8',
    titleKh: 'តួនាទីទាំង ៥ និងគំរូគ្រូដើម៖ របៀបអប់រំកូនស្របតាមគន្លងធម៌ និងការអនុវត្តជាក់ស្តែង',
    titleEn: 'The 5 Duties and First Teacher Model: Guiding Character Through Action',
    durationKh: 'រយៈពេល៖ ៨ នាទី',
    durationEn: 'Duration: 8 Minutes',
    descriptionKh: 'សិក្សាពីកាតព្វកិច្ចចម្បងទាំង៥ របស់មាតាបិតា និងរបៀបដើរតួជា "គ្រូដើម" ក្នុងការបង្រៀនកូនឱ្យចេះវៀរចាកអំពើអាក្រក់ និងប្រកាន់ខ្ជាប់អំពើល្អ (តាមរយៈច្បាប់សីល ៥)។',
    descriptionEn: 'Explore the 5 absolute duties of parents and how to act as the "First Teacher" in establishing moral boundaries (based on the 5 Precepts).',
    iconName: 'ShieldAlert',
    contentKh: `ឪពុកម្តាយគឺជា "គ្រូដើម" (First Teacher) របស់កូន។ មុនពេលកូនស្គាល់គ្រូនៅសាលា ពួកគេបានរៀនសូត្រពីកាយវិការ ភាសា និងទម្លាប់របស់ឪពុកម្តាយរួចទៅហើយ។ ហេតុនេះ ការដើរតួជាគ្រូដ៏ល្អ គឺជាកាតព្វកិច្ចដែលមិនអាចខ្វះបាន។

តួនាទីគន្លឹះទាំង ៥ របស់ឪពុកម្តាយ (The 5 Absolute Duties):
១. ហាមកូនមិនឱ្យធ្វើអំពើអាក្រក់ (Restrain from Evil): ណែនាំកូនឱ្យយល់ដឹងពីសីលធម៌ និងវៀរចាកអំពើអាក្រក់ទាំងឡាយ។
២. ណែនាំកូនឱ្យធ្វើអំពើល្អ (Guide to Goodness): បណ្ដុះស្មារតីឱ្យកូនចេះជួយយឹតយោងគ្នា ចេះដឹងគុណ និងសន្សំសេចក្ដីល្អ។
៣. ផ្តល់ឱកាសសិក្សាវិជ្ជាការ (Provide Quality Education): ជ្រើសរើសបរិស្ថានសិក្សាដ៏ត្រឹមត្រូវ ដែលបណ្តុះទាំង ចំណេះដឹង បញ្ញា និងគុណធម៌។
៤. ណែនាំដៃគូអនាគតដ៏សមគួរ (Arrange/Guide Future Relationships): ផ្តល់យោបល់ និងជួយតម្រង់ទិសដៅជីវិតស្នេហាប្រកបដោយគតិបណ្ឌិត។
៥. ចែកកេរមរតកឱ្យបានសមគួរ តាមកាលវេលា (Hand over Inheritance timely): ការផ្តល់ឱ្យកូននូវស្វ័យភាព និងទ្រព្យសម្បត្តិដ៏ត្រឹមត្រូវ ក្នុងពេលវេលាដ៏សមស្រប។

គន្លឹះអនុវត្ត៖ ប្រើប្រាស់ "ច្បាប់សីល ៥ (The 5 Precepts)" ជាគោលការណ៍ណែនាំក្នុងផ្ទះ ដូចជាការបង្វឹកកូនឱ្យចេះ៖ អាណិតអាសូរជីវិតសត្វ (សីលទី១) មានភាពស្មោះត្រង់មិនលួចលាក់ (សីលទី២) គោរពព្រំដែនគ្នា (សីលទី៣) និយាយពាក្យពិតមិនភូតភរ (សីលទី៤) និងចៀសវាងគ្រឿងស្រវឹង/ហ្គេមដែលនាំឱ្យបាត់បង់សតិ (សីលទី៥)។`,
    contentEn: `Parents are fundamentally the "First Teacher" of their offspring. Long before a child steps into a formal classroom, they have already absorbed your physical postures, verbal tones, reaction patterns, and core values.

The 5 Absolute Duties of a True Parent:
1. Restrain them from bad deeds: Establishing clear moral boundaries of what is acceptable and unacceptable behavior.
2. Guide them to goodness: Cultivating empathy, gratitude, and spontaneous acts of support.
3. Provide a high-quality education: Ensuring access to learning environments that enrich both intellect, emotional resilience, and integrity.
4. Counsel them on noble relationships: Offering life wisdom on choosing friends and life-long partners with aligned character metrics.
5. Hand over inheritance at the proper time: Empowering them with financial stewardship, career autonomy, and resources when they show true maturity.

Actionable Tip: Translate the "5 Precepts" into daily family guidelines. Frame these as high-value character jobs: Respect for life (Precept 1), respect for property and honesty (Precept 2), respect for personal boundaries (Precept 3), speaking truth without exaggeration (Precept 4), and maintaining a clean, clear mind free from addictive impulses (Precept 5).`,
  },
];

export const WISDOM_QUOTES: WisdomQuote[] = [
  {
    id: 'wq_1',
    textKh: '« ចំណេះវិជ្ជា ជាទ្រព្យជាប់ខ្លួនដែលគ្មាននរណាអាចលួចបានឡើយ »',
    textEn: '"Knowledge is a treasure that will follow its owner everywhere."',
    authorKh: 'សុភាសិតខ្មែរ',
    authorEn: 'Khmer Proverb',
  },
  {
    id: 'wq_2',
    textKh: '« ការដឹងគុណ និងការស្គាល់គុណជាលក្ខណៈនៃមនុស្សល្អ »',
    textEn: '"Gratitude is the mark of a noble and beautiful character."',
    authorKh: 'ព្រះពុទ្ធសាសនា',
    authorEn: 'Buddhist Philosophy',
  },
  {
    id: 'wq_3',
    textKh: '« ដំណក់ទឹកភ្លៀងដែលធ្លាក់ចុះជាបន្តបន្ទាប់ អាចធ្វើឱ្យក្អមពេញបានយ៉ាងណា មនុស្សមានប្រាជ្ញាដែលសន្សំចំណេះដឹង និងទម្លាប់ល្អបន្តិចម្តងៗ ក៏អាចសម្រេចសេចក្តីថ្លៃថ្នូរបានយ៉ាងនោះដែរ »',
    textEn: '"Just as rain fills a jar drop by drop, so does a wise person gather goodness and wisdom little by little."',
    authorKh: 'ព្រះធម៌',
    authorEn: 'Dharma Wisdom',
  },
];

export const AFFIRMATIONS: { kh: string; en: string }[] = [
  { kh: 'អ្នកឆ្លាត និងមានសមត្ថភាពអស្ចារ្យ!', en: 'You are smart and incredibly capable!' },
  { kh: 'រាល់កិច្ចខិតខំប្រឹងប្រែងរបស់អ្នក នឹងទទួលបានផ្លែផ្កា!', en: 'Every effort you make will blossom!' },
  { kh: 'ពិភពលោកត្រូវការស្នាមញញឹមរបស់អ្នក!', en: 'The world needs your smile!' },
  { kh: 'អ្នកអាចធ្វើរឿងអស្ចារ្យបានច្រើន!', en: 'You can do so many wonderful things!' },
  { kh: 'កំហុសគឺជាមេរៀនដែលធ្វើឱ្យអ្នកកាន់តែខ្លាំង!', en: 'Mistakes are lessons that make you stronger!' },
];

export const PARENTING_INSIGHTS: { id: number; kh: string; en: string }[] = [
  { id: 1, kh: 'លើកទឹកចិត្តកូនដោយការសរសើរពីការខិតខំប្រឹងប្រែង មិនមែនតែលទ្ធផលនោះទេ។', en: 'Praise effort, not just the outcome, to build a growth mindset.' },
  {
    id: 2,
    kh: 'ចំណាយពេលស្តាប់កូនដោយយកចិត្តទុកដាក់ពេលពួកគេនិយាយ នោះពួកគេនឹងរៀនស្តាប់អ្នកវិញ។',
    en: 'Listen actively when your child speaks; they will learn to listen to you.',
  },
  { id: 3, kh: 'កំហុសគឺជាឱកាសសម្រាប់ការរៀនសូត្រ មិនមែនជាការដាក់ទោសជានិច្ចនោះទេ។', en: 'Mistakes are opportunities for learning, not always a reason for punishment.' },
  { id: 4, kh: 'បង្កើតទម្លាប់អានសៀវភៅជាមួយគ្នាមុនពេលចូលគេង។', en: 'Create a habit of reading books together before bedtime.' },
];

/** The "action checklist" every lesson ends with in the source app. */
export const ACTION_CHECKLIST: { kh: string; en: string }[] = [
  { kh: 'ទាញយក និងបោះពុម្ពបញ្ជីសន្លឹកភារកិច្ចរូបវន្ត។', en: 'Download and print the physical task cards.' },
  { kh: 'រៀបចំប្រជុំគ្រួសារដំបូងរយៈពេល ១៥នាទី ដើម្បីប្រកាសជាផ្លូវការតួនាទី CEO ដល់កូន។', en: 'Hold a 15-minute family meeting to officially announce the CEO role.' },
  { kh: 'សន្យាមិនស្តីបន្ទោស ឬកាត់ពិន្ទុដែលកូនរកបានរួចឡើយ។', en: 'Promise not to scold or deduct points already earned.' },
];

export const BOOK_CREDIT = {
  titleKh: 'ឱពុកម្តាយល្អពិត របស់កូន',
  titleEn: 'Real Good Parents of Children',
  authorKh: 'ស៊ាន វ៉ិត',
  authorEn: 'Sean Vit',
};
