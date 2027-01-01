'use strict';
// node --test test/   (run from the node/ folder; expects ../fathers.sqlite built from anf01.xml)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const Database = require('better-sqlite3');
const { Fathers, parseBibleRef } = require('../fathers-queries');

const db = new Database(path.join(__dirname, '..', '..', 'fathers.sqlite'), { readonly: true });
const links = require('../../links.json');
const f = new Fathers(db, { links });

const AH = 'against-heresies', DIAL = 'dialogue-with-trypho', APOL1 = 'the-first-apology', APOL2 = 'the-second-apology';
const SMYRN = 'epistle-to-the-smyrnaeans-shorter-and-longer-versions', CLEM = 'first-epistle-to-the-corinthians';

// [citation, expectation]
//   slug/loc: work and first passage location; pages: a printed page that must be among the result's pages
//   (pages are the standard ANF citations found in secondary literature, not values read back from the db)
//   note: a regex one of the notes must match; error: the lookup must fail (regex on the message)
const CASES = [
  // Irenaeus, Against Heresies — the many ways it is cited
  ['Irenaeus, Adv. Haer. III.iii.2', { slug: AH, loc: '3.3.2', pages: ['415', '416'] }],
  ['AH 3.3.2', { slug: AH, loc: '3.3.2', pages: ['415'] }],
  ['Haer. 3.3.2', { slug: AH, loc: '3.3.2' }],
  ['Adversus Haereses 3,3,2', { slug: AH, loc: '3.3.2' }],
  ['Iren. Haer. III, 3, 2', { slug: AH, loc: '3.3.2' }],
  ['Against Heresies III.iii.2', { slug: AH, loc: '3.3.2' }],
  ['Irenaeus 3.3.2', { slug: AH, loc: '3.3.2' }],
  ['Irenaeus, Against Heresies, Book III, ch. 3, sec. 2', { slug: AH, loc: '3.3.2' }],
  ['St. Irenaeus of Lyons, AH 3.3.2', { slug: AH, loc: '3.3.2' }],
  ['AH 4.20.7', { slug: AH, loc: '4.20.7', pages: ['490'] }],
  ['Adv. haer. 4.20.7', { slug: AH, loc: '4.20.7' }],
  ['AH 3.1.1', { slug: AH, loc: '3.1.1', pages: ['414'] }],
  ['AH 5.33.3', { slug: AH, loc: '5.33.3', pages: ['562'] }],
  ['AH 3.3.1-3', { slug: AH, loc: '3.3.1', count: 3 }],
  ['AH 3.3.2–3.4.1', { slug: AH, loc: '3.3.2', lastLoc: '3.4.1' }],
  ['AH 3 praef', { slug: AH, loc: '3.0' }],
  ['AH III.Pref.', { slug: AH, loc: '3.0' }],
  ['AH 3', { overview: true }],
  ['AH 3.99', { error: /no such passage/ }],
  // Justin Martyr
  ['Dial. 81', { slug: DIAL, loc: '81', pages: ['239', '240'] }],
  ['Dial. 81.4', { slug: DIAL, loc: '81', note: /does not number sections/ }],
  ['Justin, Dialogue with Trypho, ch. 81', { slug: DIAL, loc: '81' }],
  ['Dialogus cum Tryphone 81', { slug: DIAL, loc: '81' }],
  ['Dial. Tryph. 80-81', { slug: DIAL, loc: '80', lastLoc: '81' }],
  ['Dial. 200', { error: /no such passage/ }],
  ['1 Apol. 66', { slug: APOL1, loc: '66', pages: ['185'] }],
  ['Apol. 1.66', { slug: APOL1, loc: '66' }],
  ['Apol. I, 66', { slug: APOL1, loc: '66' }],
  ['Justin Martyr, First Apology 66.3', { slug: APOL1, loc: '66', note: /does not number sections/ }],
  ['I Apol 67', { slug: APOL1, loc: '67' }],
  ['Apology 46', { error: /more than one work/ }], // Justin's or Tertullian's
  ['Justin, Apology 46', { slug: APOL1, loc: '46' }],
  ['2 Apol. 10', { slug: APOL2, loc: '10' }],
  ['Apol. 2.10', { slug: APOL2, loc: '10' }],
  ['Justin 66', { error: /which work/ }],
  // Ignatius
  ['Ign. Smyrn. 8', { slug: SMYRN, loc: '8', pages: ['89'], recension: 'shorter' }],
  ['Ignatius, To the Smyrnaeans 8.2', { slug: SMYRN, loc: '8', note: /does not number sections/ }],
  ['Ad Smyrnaeos 8', { slug: SMYRN, loc: '8' }],
  ['Ign. Eph. 7.2', { slug: 'epistle-to-the-ephesians-shorter-and-longer-versions', loc: '7' }],
  ['Ignatius, Letter to the Romans 4', { slug: 'epistle-to-the-romans-shorter-and-longer-versions', loc: '4' }],
  ['Ign. Rom. 4.1', { slug: 'epistle-to-the-romans-shorter-and-longer-versions', loc: '4' }],
  ['Ign. Magn. 6', { slug: 'epistle-to-the-magnesians-shorter-and-longer-versions', loc: '6' }],
  ['Ign. Trall. 9', { slug: 'epistle-to-the-trallians-shorter-and-longer-versions', loc: '9' }],
  ['Ign. Phld. 4', { slug: 'epistle-to-the-philadelphians-shorter-and-longer-versions', loc: '4' }],
  ['Ign. Pol. 3', { slug: 'epistle-to-polycarp-shorter-and-longer-versions', loc: '3' }],
  // Clement, Diognetus, Polycarp, Barnabas
  ['1 Clem. 42', { slug: CLEM, loc: '42', pages: ['16'] }],
  ['1 Clem 42.4', { slug: CLEM, loc: '42', note: /does not number sections/ }],
  ['Clement of Rome, 1 Cor. 42', { slug: CLEM, loc: '42' }],
  ['I Clement 5', { slug: CLEM, loc: '5', pages: ['6'] }],
  ['Diogn. 5', { slug: 'epistle-to-diognetus', loc: '5', pages: ['26'] }],
  ['Epistle to Diognetus 5.5', { slug: 'epistle-to-diognetus', loc: '5' }],
  ['Mart. Pol. 9', { slug: 'the-martyrdom-of-polycarp', loc: '9', pages: ['41'] }],
  ['Martyrdom of Polycarp 9.3', { slug: 'the-martyrdom-of-polycarp', loc: '9' }],
  ['Pol. Phil. 7', { slug: 'epistle-to-the-philippians', loc: '7', pages: ['34'] }],
  ['Polycarp, Philippians 7.1', { slug: 'epistle-to-the-philippians', loc: '7' }],
  ['Barn. 6', { slug: 'the-epistle-of-barnabas', loc: '6' }],
  ['Epistle of Barnabas 6.13', { slug: 'the-epistle-of-barnabas', loc: '6' }],
  // page citations
  ['ANF 1:415', { pagesExact: 'ANF 1:415' }],
  ['ANF I, p. 415', { pagesExact: 'ANF 1:415' }],
  ['ANF 1:415-416', { pagesExact: 'ANF 1:415–416' }],
  ['NPNF2 15:1', { error: /not imported/ }],
  // canon lists, under the titles scholars cite them by
  ['Council of Laodicea, Canones Laodiceni 60', { slug: 'canons-of-laodicea', loc: '60' }],
  ['Athanasius, Epistula festalis 39', { slug: 'letters-of-athanasius-with-two-ancient-chronicles-of-his-life', loc: '39' }],
  ['Gregory of Nazianzus, Carm. 1.1.12', { slug: 'from-the-metre-poems-of-st-gregory-theologus-specifying-which-books-of-the-old-and-new-testament-should-be-read' }],
  ['Amphilochius, Iambi ad Seleucum', { slug: 'from-the-iambics-of-st-amphilochius-the-bishop-to-seleucus-on-the-same-subject' }],
  ['ANF 1:415-410', { error: /runs backwards/ }],
  ['ANF 1:415-9999', { error: /not found/ }],
  // things that must NOT resolve to something in the imported volumes
  ['Bede, Hist. eccl. 1.1', { error: /no imported work/ }],          // a Father the three series do not have
  // a title two imported authors share needs the author
  ['De Res. 3', { error: /more than one work/ }],
  ['Justin, De Res. 3', { slug: 'on-the-resurrection-fragments', loc: '3' }],
  ['Athenagoras, De Res. 3', { slug: 'the-resurrection-of-the-dead', loc: '3' }],

  // ANF 2. Hermas: Vision / Commandment / Similitude as works, 'Vision Third' + inline 'Chap. IV.' -> 3.4
  ['Herm. Vis. 3.4', { slug: 'visions', loc: '3.4' }],
  ['Shepherd of Hermas, Mand. 4', { slug: 'commandments', loc: '4.1' }],
  ['Herm. Sim. 9.12', { slug: 'similitudes', loc: '9.12' }],
  ['Hermas 3.4', { error: /which work of Hermas/ }],
  ['Tatian, Or. 5', { slug: 'address-to-the-greeks', loc: '5' }],
  ['Tatian 5', { slug: 'address-to-the-greeks', loc: '5' }],
  // books nested as 'Book I' divisions inside the work
  ['Theophilus, Ad Autol. 2.10', { slug: 'theophilus-to-autolycus', loc: '2.10' }],
  ['Theophilus 2.22', { slug: 'theophilus-to-autolycus', loc: '2.22' }],
  ['Athenagoras, Leg. 10', { slug: 'a-plea-for-the-christians', loc: '10' }],
  ['Clem. Alex. Strom. 7.16', { slug: 'the-stromata-or-miscellanies', loc: '7.16' }],
  ['Clement of Alexandria, Stromata 1.5', { slug: 'the-stromata-or-miscellanies', loc: '1.5' }],
  ['Strom. 3.1', { slug: 'the-stromata-or-miscellanies', loc: '3.1' }], // Book III, printed in Latin; 'Caput I.' headings
  ['Paed. 1.6', { slug: 'the-instructor', loc: '1.6' }],
  ['Paed. 2.1', { slug: 'the-instructor', loc: '2.1' }], // 'Chap. I.—On Eating.'
  ['Protr. 11', { slug: 'exhortation-to-the-heathen', loc: '11' }],
  ['Quis div. 42', { slug: 'who-is-the-rich-man-that-shall-be-saved', loc: '42' }], // chapter from the opening 'XLII.'
  ['Strom. 9.1', { error: /no such passage/ }],
  ['Paed. 1.99', { error: /no such passage/ }],
  ['ANF 2:14', { pagesExact: 'ANF 2:14' }],

  // ANF 3, Tertullian. Div1s are Parts, not authors; chapter numbers come from 'Chapter II.—…' heading
  // paragraphs, which (with the work's title block before them) are editorial, not Tertullian's text.
  ['Tert. Apol. 39', { slug: 'apology', loc: '39' }],
  ['Tertullian, Apologeticum 50', { slug: 'apology', loc: '50' }],
  ['Tert. Apol. 51', { error: /no such passage/ }],
  ['Praescr. 7', { slug: 'the-prescription-against-heretics', loc: '7' }],
  ['De Praescriptione Haereticorum 36', { slug: 'the-prescription-against-heretics', loc: '36' }],
  ['Adv. Marc. 1.1', { slug: 'the-five-books-against-marcion', loc: '1.1' }], // CCEL titles it 'Preface.'; ANF prints Chapter I
  ['Tert. Marc. 4.5', { slug: 'the-five-books-against-marcion', loc: '4.5' }],
  ['Ad Nat. 2.1', { slug: 'ad-nationes', loc: '2.1' }],
  ['Ad Nat. 1.21', { error: /no such passage/ }],
  ['De Anima 1', { slug: 'a-treatise-on-the-soul', loc: '1' }],
  ['Tert. Prax. 2', { slug: 'against-praxeas', loc: '2' }],
  ['Tertullian, De Carne Christi 5', { slug: 'on-the-flesh-of-christ', loc: '5' }],
  ['Res. carn. 8', { slug: 'on-the-resurrection-of-the-flesh', loc: '8' }],
  ['Res. 8', { error: /more than one work/ }],
  ['Tert. Bapt. 1', { slug: 'on-baptism', loc: '1' }],
  ['De Oratione 9', { slug: 'on-prayer', loc: '9' }],
  ['Tert. Herm. 1', { slug: 'against-hermogenes', loc: '1' }],
  ['Herm. Vis. 1', { slug: 'visions', loc: '1.1' }],
  ['Pass. Perp. 0', { slug: 'the-passion-of-the-holy-martyrs-perpetua-and-felicitas', loc: '0' }],
  ['Tertullian 39', { error: /which work of Tertullian/ }],

  // ANF 4. Part Fourth of Tertullian; the anonymous poems as works of their own (Pseudo-Tertullian)
  ['Tert. Pud. 21', { slug: 'on-modesty', loc: '21' }],
  ['Tert. Ux. 2.8', { slug: 'to-his-wife', loc: '2.8' }], // books titled just 'I', 'II'
  ['De Fuga 14', { slug: 'de-fuga-in-persecutione', loc: '14' }], // chapters only as '14. But how…'
  ['Ps.-Tert. Carmen adversus Marcionem 1', { slug: 'five-books-in-reply-to-marcion' }], // a book with no chapters
  ['Pseudo-Tertullian, Adv. omn. haer. 3', { slug: 'appendix-against-all-heresies', loc: '3' }],
  ['Minucius Felix, Octavius 9', { slug: 'the-octavius-of-minucius-felix', loc: '9' }],
  ['Commodianus 66', { slug: 'the-instructions-of-commodianus', loc: '66' }], // 'LXVI.—Of a Deceitful Peace.'
  ['Commod. Instr. 67', { error: /no such passage/ }], // missing from CCEL's text
  ['Origen, De Principiis 1.1', { slug: 'origen-de-principiis', loc: '1.1.1' }],
  ['Origen, De principiis, preface 8', { slug: 'origen-de-principiis', loc: '0.8' }], // the preface stands before the books
  ['Clement of Alexandria, Eclogae propheticae 48', { slug: 'prophetic-eclogues-eclogae-propheticae', loc: '48' }], // ANF 8 titles it 'Excerpts of Theodotus'
  ['C. Cels. 8.75', { slug: 'origen-against-celsus', loc: '8.75' }],
  ['Origen, Ep. ad Afr. 1', { slug: 'a-letter-from-origen-to-africanus', loc: '1' }], // unnumbered opening = §1
  ['Africanus, Letter to Origen 1', { slug: 'a-letter-to-origen-from-africanus-about-the-history-of-susanna', loc: '1' }],

  // ANF 5. Collections split into works (Cyprian's treatises, Hippolytus' pieces); the epistles stay one work
  ['Cyprian, Ep. 62.2', { slug: 'the-epistles-of-cyprian', loc: '62.2' }], // ANF (Oxford) numbering
  ['Cyprian, De unitate 4', { slug: 'on-the-unity-of-the-church', loc: '4' }],
  ['De Dominica Oratione 8', { slug: 'on-the-lord-s-prayer', loc: '8' }],
  ['Cypr. Test. 1.1', { slug: 'three-books-of-testimonies-against-the-jews', loc: '1.1' }],
  ['Hipp. Ref. 9.7', { slug: 'the-refutation-of-all-heresies', loc: '9.7' }],
  ['Hippolytus, Antichr. 5', { slug: 'treatise-on-christ-and-antichrist', loc: '5' }],
  ['C. Noet. 1', { slug: 'against-the-heresy-of-one-noetus', loc: '1' }],
  ['Novat. Trin. 31', { slug: 'a-treatise-of-novatian-concerning-the-trinity', loc: '31' }], // 'Chapter XXXI. Argument.—'
  ['Pontius, Vita Cypriani 1', { slug: 'the-life-and-passion-of-cyprian-bishop-and-martyr-by-pontius-the-deacon', loc: '1' }],
  ['Ps.-Cypr. De Spectaculis 1', { slug: 'on-the-public-shows', loc: '1' }],
  ['De Spectaculis 1', { error: /more than one work/ }], // Tertullian's or pseudo-Cyprian's
  ['Ps.-Hipp. De Consummatione Mundi 2', { slug: 'a-discourse-by-the-most-blessed-hippolytus-bishop-and-martyr-on-the-end-of-the-world-and-on-antichrist-and-on-the-second-coming-of-our-lord-jesus-christ', loc: '2' }],
  ['Caius 2', { slug: 'from-a-dialogue-or-disputation-against-proclus', loc: '2' }],

  // ANF 6. Minor writers as authors, 'Argument I.' / 'Topic I.' / 'Canon I.' heads, the Banquet's discourses as books
  ['Greg. Thaum. Paneg. 6', { slug: 'the-oration-and-panegyric-addressed-to-origen', loc: '6' }],
  ['Ps.-Greg. Thaum. Twelve Topics 1', { slug: 'twelve-topics-on-the-faith', loc: '1' }],
  ['Methodius, Symp. 3.8', { slug: 'the-banquet-of-the-ten-virgins-or-concerning-chastity', loc: '3.8' }],
  ['Meth. Res. 1.1', { slug: 'from-the-discourse-on-the-resurrection', loc: '1.1' }],
  ['Peter of Alexandria, Can. 1', { slug: 'the-canonical-epistle-with-the-commentaries-of-theodore-balsamon-and-john-zonaras', loc: '1', count: 1 }],
  ['Arnobius 2.5', { slug: 'the-seven-books-of-arnobius-against-the-heathen-adversus-gentes', loc: '2.5', count: 1 }],
  ['Africanus, Ep. ad Arist. 2', { slug: 'the-epistle-to-aristides', loc: '2' }],
  ['Dionysius of Alexandria, To Fabius 1', { slug: 'to-fabius-bishop-of-antioch', loc: '1' }],
  ['Theonas 1', { slug: 'the-epistle-of-theonas-bishop-of-alexandria-to-lucianus-the-chief-chamberlain', loc: '1' }],

  // ANF 7. Lactantius with the Epitome apart; the Apostolic Constitutions one work in eight books
  ['Lact. Inst. 4.13', { slug: 'the-divine-institutes', loc: '4.13' }],
  ['Lactantius, Epit. 5', { slug: 'the-epitome-of-the-divine-institutes', loc: '5' }],
  ['De Mort. Pers. 44', { slug: 'of-the-manner-in-which-the-persecutors-died', loc: '44', pages: ['318'] }],
  ['Const. Ap. 2.57', { slug: 'constitutions-of-the-holy-apostles', loc: '2.57' }],
  ['Const. Ap. 1.10', { slug: 'constitutions-of-the-holy-apostles', loc: '1.10' }],   // the run carries across 'Sec. III.'
  ['Did. 9', { slug: 'the-teaching-of-the-twelve-apostles', loc: '9.1' }],   // verse numbers are sections
  ['Didache 9.5', { slug: 'the-teaching-of-the-twelve-apostles', note: /no paragraph numbered/ }],   // verse numbers inside the text
  ['2 Clem. 1', { slug: 'the-second-epistle-of-clement', loc: '1' }],
  ['Victorinus, In Apoc. 4', { slug: 'commentary-on-the-apocalypse-of-the-blessed-john', loc: '4.1' }],   // Apocalypse 4:1
  ['Nicene Creed', { slug: 'the-nicene-creed', note: /does not number/ }],   // a short unnumbered work comes back whole
  ['Didache', { error: /give a chapter/ }],

  // ANF 8. Pseudo-Clementines, apocrypha with arabic chapter heads, Remains split by author
  ['Clem. Hom. 3.4', { slug: 'the-clementine-homilies', loc: '3.4' }],
  ['Clem. Recog. 1.1', { slug: 'the-recognitions-of-clement', loc: '1.1' }],
  ['Clement 1', { slug: 'first-epistle-to-the-corinthians' }],   // plain 'Clement' is still Clement of Rome
  ['T. Levi 3', { slug: 'the-testament-of-levi-concerning-the-priesthood-and-arrogance', loc: '3' }],
  ['Prot. Jas. 19', { slug: 'the-protevangelium-of-james', loc: '19' }],
  ['Gos. Nic. 1', { slug: 'the-gospel-of-nicodemus-part-i-the-acts-of-pilate-first-greek-form', loc: '1' }],
  ['Descent into Hell 1', { slug: 'the-gospel-of-nicodemus-part-ii-the-descent-of-christ-into-hell-greek-form', loc: '1' }],
  ['Hegesippus 1', { slug: 'fragments-from-his-five-books-of-commentaries-on-the-acts-of-the-church', loc: '1' }],
  ['Acts of Paul and Thecla', { slug: 'acts-of-paul-and-thecla' }],
  ['Bardesan 1', { error: /not numbered in ANF/ }],
  ['Mar Jacob, Homilies', { error: /too long to return whole/ }],
  ['Methodius', { error: /only the author/ }],

  // ANF 9. A work in two volumes: the earlier first, the later as fallback or when its volume is claimed
  ['1 Clem. 5', { slug: 'first-epistle-to-the-corinthians', loc: '5', note: /Also in ANF 9/ }],
  ['1 Clem. 60', { slug: 'the-first-epistle-of-clement-to-the-corinthians', loc: '60', note: /does not have this passage/ }],
  ['1 Clem. 5 (ANF 9:230)', { slug: 'the-first-epistle-of-clement-to-the-corinthians', loc: '5' }],
  ['Diatessaron 6.3', { slug: 'the-diatessaron', loc: '6.1', note: /paragraph that contains it/ }],   // [1]…[4] in one paragraph
  ['Diatessaron 6.1-6.21', { slug: 'the-diatessaron', count: 3 }],
  ['Test. Abr. 2.5', { slug: 'the-testament-of-abraham', loc: '2.5' }],   // Version II, chapter 5
  ['Aristides 2', { slug: 'the-apology-of-aristides-the-philosopher-translated-from-the-syriac', loc: '2' }],
  ['Aristides, Apol. Gr. 1', { slug: 'the-apology-of-aristides-as-it-is-preserved-in-the-history-of-barlaam-and-josaphat-translated-from-the-greek', loc: '1' }],
  ['Gos. Pet. 2', { slug: 'the-gospel-according-to-peter', loc: '2' }],   // '2 And there was standing…'
  ['Orig. Comm. Mt. 10.1', { slug: 'origen-s-commentary-on-matthew', loc: '10.1' }],

  // NPNF1 1–8: Augustine
  ['Augustine, Conf. 1.1.1', { slug: 'the-confessions', loc: '1.1.1', pages: ['45'] }],
  ['Confessions VIII.xii.29', { slug: 'the-confessions', loc: '8.12.29', pages: ['127'] }],
  ['St. Augustine, Confessions, Book 8, ch. 12, sec. 29', { slug: 'the-confessions', loc: '8.12.29' }],
  ['Conf. 8.12.29 (NPNF1 1:127)', { slug: 'the-confessions', loc: '8.12.29' }],
  ['NPNF1 1:127', { pagesExact: 'NPNF1 1:127' }],
  ['NPNF 2:409', { pagesExact: 'NPNF1 2:409' }],
  ['Civ. Dei 19.13', { slug: 'city-of-god', loc: '19.13', pages: ['409'] }],
  ['De civitate Dei XIV.28', { slug: 'city-of-god', loc: '14.28', pages: ['282'] }],
  ['City of God 1 praef', { slug: 'city-of-god', loc: '1.0' }],
  ['Doctr. chr. 1.35.39', { slug: 'on-christian-doctrine', loc: '1.35.39' }],
  ['Augustine, De Trinitate 15.17.27', { slug: 'on-the-holy-trinity', loc: '15.17.27' }],
  ['Trin. 15.17.27', { error: /more than one work/ }],             // Novatian's De Trinitate too
  ['Ench. 32', { slug: 'the-enchiridion', loc: '32' }],
  ['Augustine, Ep. 54.2', { slug: 'letters-of-st-augustin', loc: '54.2' }],
  ['Augustine, Ep. 45', { error: /no such passage/ }],            // NPNF gives only the editor's summary
  ['De bono coniugali 24.32', { slug: 'on-the-good-of-marriage', loc: '32', note: /only the paragraph/ }],
  ['Bon. conj. 3', { slug: 'on-the-good-of-marriage', loc: '3' }],
  ['C. Faust. 22.27', { slug: 'reply-to-faustus-the-manichaean', loc: '22.27' }],
  ['C. litt. Pet. 2.8.20', { slug: 'answer-to-the-letters-of-petilian-the-donatist', loc: '2.8.20' }],
  // NPNF1 5 prints 'Chapter 5 [III.]': Benedictine chapter III, section 5
  ['Spir. et litt. 3.5', { slug: 'a-treatise-on-the-spirit-and-the-letter', loc: '3.5' }],
  ['De gratia et libero arbitrio 2.4', { slug: 'a-treatise-on-grace-and-free-will', loc: '2.4' }],
  ['Persev. 14.35', { slug: 'a-treatise-on-the-gift-of-perseverance', loc: '14.35' }],
  ['Praed. sanct. 3.7', { slug: 'a-treatise-on-the-predestination-of-the-saints', loc: '3.7' }],
  ['De serm. Dom. 1.1.1', { slug: 'our-lord-s-sermon-on-the-mount', loc: '1.1.1' }],
  ['Cons. Ev. 1.1.1', { slug: 'the-harmony-of-the-gospels', loc: '1.1.1' }],
  // Latin abbreviations cite Augustine's sermons by Benedictine number and the psalms by the Latin numbers;
  // the English titles use NPNF's own numbers
  ['Serm. 52.1', { slug: 'sermons-on-selected-lessons-of-the-new-testament', loc: '2.1', note: /Serm\. 52 is the Benedictine number; NPNF1 prints it as its Sermon 2/ }],
  ['Sermon 2.1', { slug: 'sermons-on-selected-lessons-of-the-new-testament', loc: '2.1', note: /used NPNF's number/ }],
  ['Augustine, Sermo 112', { slug: 'sermons-on-selected-lessons-of-the-new-testament', loc: '62.1' }],   // heading misprints XCII
  ['Serm. 300', { error: /not in NPNF1 6/ }],
  ['In Ioh. tr. 26.4', { slug: 'lectures-or-tractates-on-the-gospel-according-to-st-john', loc: '26.4' }],
  ['In ep. Ioh. tr. 7.8', { slug: 'ten-homilies-on-the-first-epistle-of-john', loc: '7.8' }],
  ['Sol. 1.6.12', { slug: 'two-books-of-soliloquies', loc: '1.12', note: /only the paragraph/ }],
  ['En. Ps. 50.3', { slug: 'expositions-on-the-book-of-psalms', loc: '51.3', note: /NPNF1 prints it as its Psalm 51/ }],
  ['Augustine, Enarrationes in Psalmos 21.2', { slug: 'expositions-on-the-book-of-psalms', loc: '22.2' }],
  ['Exposition on Psalm 51.3', { slug: 'expositions-on-the-book-of-psalms', loc: '51.3', note: /used NPNF's number/ }],
  ['En. Ps. 9.5', { slug: 'expositions-on-the-book-of-psalms', loc: '9.5', note: /divides En\. Ps\. 9/ }],
  ['En. Ps. 9.25', { error: /cannot be matched/ }],
  ['En. Ps. 115.2', { slug: 'expositions-on-the-book-of-psalms', loc: '116.2', note: /114 and 115 together/ }],

  // NPNF1 9–14: John Chrysostom
  ['John Chrysostom, Hom. in Matt. 50.3', { slug: 'homilies-on-the-gospel-of-saint-matthew', loc: '50.3', pages: ['302'] }],
  ['Chrysostom, Homilies on Matthew 12.1', { slug: 'homilies-on-the-gospel-of-saint-matthew', loc: '12.1' }],   // section 1 unprinted
  ['Hom. in Matt. 55.1', { slug: 'homilies-on-the-gospel-of-saint-matthew', loc: '55.1', pages: ['324'] }],   // 'Homily LV.' over CCEL's n="LIII"
  ['Hom. in Matt. 90', { slug: 'homilies-on-the-gospel-of-saint-matthew', loc: '90.1' }],
  ['Hom. in Matt. 53', { slug: 'homilies-on-the-gospel-of-saint-matthew', loc: '53.1', note: /lost the heading/ }],
  ['Hom. in Matt. 71.2', { slug: 'homilies-on-the-gospel-of-saint-matthew', note: /has no section numbers/ }],
  ['Chrysostom, Hom. in Jo. 1.2', { slug: 'homilies-on-the-gospel-of-st-john', loc: '1.2', pages: ['1'] }],   // '[2.] For the son of thunder…'
  ['Hom. in Jo. 88', { slug: 'homilies-on-the-gospel-of-st-john', loc: '88.1' }],
  ['Hom. in Heb. 1.1', { slug: 'homilies-on-the-epistle-to-the-hebrews', loc: '1.1', pages: ['366'] }],
  ['Hom. in Heb. 0.1', { slug: 'homilies-on-the-epistle-to-the-hebrews', loc: '0.1' }],   // Chrysostom's own argument
  ['Hom. in 1 Cor. 7.4', { slug: 'homilies-on-first-corinthians', loc: '7.4', pages: ['35'] }],
  ['Hom. in 2 Cor. 2.2', { slug: 'homilies-on-second-corinthians', loc: '2.2' }],
  ['Hom. in Rom. 0', { slug: 'homilies-on-the-epistle-to-the-romans', loc: '0' }],
  ['Hom. in Rom. 32', { slug: 'homilies-on-the-epistle-to-the-romans', loc: '32' }],
  ['Hom. in Act. 1', { slug: 'homilies-on-the-acts-of-the-apostles', loc: '1', pages: ['1'] }],
  ['Hom. in Eph. 4.2', { slug: 'homilies-on-ephesians', loc: '4', note: /does not number sections/ }],
  ['Comm. in Gal. 1', { slug: 'commentary-on-galatians', loc: '1' }],
  ['Hom. in Phil. 0', { slug: 'homilies-on-philippians', loc: '0.1' }],   // the Introductory Discourse numbers from '2.'
  ['Hom. in Philem. 3', { slug: 'homilies-on-philemon', loc: '3' }],
  ['Hom. in 2 Thess. 1', { slug: 'homilies-on-2-thessalonians', loc: '1' }],
  ['Chrys., De sacerdotio 3.4', { slug: 'treatise-concerning-the-christian-priesthood', loc: '3.4', pages: ['46'] }],
  ['De sac. 6.4', { slug: 'treatise-concerning-the-christian-priesthood', loc: '6.4' }],
  ['Ad Theod. laps. 2.3', { slug: 'an-exhortation-to-theodore-after-his-fall', loc: '2.3' }],
  ['Ad pop. Ant. 2.3', { slug: 'homilies-on-the-statues', loc: '2.3', pages: ['345'] }],
  ['De statuis 21.1', { slug: 'homilies-on-the-statues', loc: '21.1' }],
  ['Cat. illum. 2.3', { slug: 'instructions-to-catechumens', loc: '2.3' }],
  ['De diabolo tentatore 3.1', { slug: 'three-homilies-concerning-the-power-of-demons', loc: '3.1' }],
  ['In Eutrop. 2.5', { slug: 'two-homilies-on-eutropius', loc: '2.5' }],
  ['Quod nemo laeditur 3', { slug: 'no-one-can-harm-the-man-who-does-not-injure-himself', loc: '3' }],
  ['In s. Ignatium 2', { slug: 'homily-on-s-ignatius', loc: '2' }],
  ['Letters to Olympias 2', { slug: 'letters-of-st-chrysostom-to-olympias', loc: '2.1', note: /NPNF's order/ }],
  ['NPNF1 10:331', { pagesExact: 'NPNF1 10:331' }],
  ['Homilies on John 1.2', { slug: 'homilies-on-the-gospel-of-st-john', loc: '1.2' }],

  // NPNF2 1–14
  ['Eusebius, HE 3.39.4', { slug: 'church-history', loc: '3.39.4', pages: ['171'] }],
  ['Eus. Mart. Pal. 11', { slug: 'the-martyrs-of-palestine', loc: '11.1' }],
  ['Socrates, HE 1.8', { slug: 'ecclesiastical-history-of-socrates', loc: '1.8' }],
  ['Sozomen, HE 2.1', { slug: 'ecclesiastical-history-of-sozomen', loc: '2.1' }],
  ['Theodoret, HE 1.4', { slug: 'ecclesiastical-history-of-theodoret', loc: '1.4' }],
  ['Athanasius, De Inc. 54', { slug: 'the-incarnation-of-the-word', loc: '54.1' }],          // '§54.': a chapter
  ['Athanasius, C. Gent. 2', { slug: 'against-the-heathen-contra-gentes', loc: '2.1' }],
  ['Athanasius, Or. c. Ar. 1.8', { slug: 'against-the-arians-orationes-contra-arianos-iv', loc: '1.8' }],   // in a book: '§8.' a section
  ['Athanasius, Vita Ant. 14', { slug: 'life-of-antony-vita-antoni', loc: '14', pages: ['200'] }],
  ['Gregory of Nyssa, C. Eun. 1.2', { slug: 'against-eunomius', loc: '1.2', pages: ['36'] }],   // rebuilt from CCEL's ePUB
  ['Greg. Nyss., De hom. opif. 16.7', { slug: 'on-the-making-of-man', loc: '16.7', pages: ['404'] }],
  ['Gregory of Nyssa, Or. Cat. 5', { slug: 'the-great-catechism', loc: '5' }],
  ['Jerome, Ep. 22.30', { slug: 'the-letters-of-st-jerome', loc: '22.30' }],
  ['Adv. Jov. 1.3', { slug: 'against-jovinianus', loc: '1.3' }],
  ['Cyril of Jerusalem, Cat. 4.2', { slug: 'catechetical-lectures', loc: '4.2', pages: ['19'] }],
  ['Greg. Naz. Or. 29.2', { slug: 'orations', loc: '29.2', pages: ['301'] }],             // 'II. The three most ancient…'
  ['Basil, De Spiritu Sancto 9.22', { slug: 'de-spiritu-sancto', loc: '9.22', pages: ['15'] }],
  ['Hilary, De Trin. 2.1', { slug: 'de-trinitate-or-on-the-trinity', loc: '2.1' }],
  ['John of Damascus, De fide orth. 3.12', { slug: 'exposition-of-the-orthodox-faith', loc: '3.12' }],
  ['Ambrose, De Off. 1.1.1', { slug: 'on-the-duties-of-the-clergy', loc: '1.1.1' }],
  ['Ambrose, Ep. 20.1', { slug: 'letters-of-ambrose', loc: '20.1' }],
  ['Cassian, Conf. 9.15', { slug: 'conferences', loc: '9.15' }],                          // Conference as a book
  ['Cassian, Inst. 4.1', { slug: 'institutes', loc: '4.1' }],
  ['Leo, Ep. 28.3', { slug: 'letters-of-leo', loc: '28.3', pages: ['40'] }],               // 'III. …': the editor's head
  ['Leo, Serm. 21.3', { slug: 'sermons-of-leo', loc: '21.3' }],
  ['Gregory the Great, Reg. Past. 1.1', { slug: 'pastoral-rule', loc: '1.1' }],
  ['Gregory the Great, Ep. 1.1', { slug: 'register-of-the-epistles', loc: '1.1' }],
  ['Gregory the Great, Ep. 9.1', { slug: 'register-of-the-epistles', loc: '9.1', pages: ['1'] }],   // continued in NPNF2 13
  ['Aphrahat, Dem. 1.2', { slug: 'demonstrations', loc: '1.2' }],
  ['Nicaea, Canon 6', { slug: 'canons-of-nicaea', loc: '6', pages: ['15'] }],
  ['Chalcedon, Can. 28', { slug: 'canons-of-chalcedon', loc: '28', pages: ['287'] }],
  ['Apostolic Canons 85', { slug: 'the-canons-of-the-holy-and-altogether-august-apostles', loc: '85' }],
  ['Conf. 1.1.1', { slug: 'the-confessions', loc: '1.1.1', note: /also fits John Cassian, Conferences/ }],   // the older meaning holds
  ['Dial. 81.4', { slug: 'dialogue-with-trypho', note: /also fits/ }],
  ['Theodoret, Dial. 1', { slug: 'dialogues-eranistes' }],
  ['NPNF2 5:36', { pagesExact: 'NPNF2 5:36' }],
];

for (const [ref, exp] of CASES) {
  test(ref, () => {
    const r = f.resolve(ref);
    if (exp.error) {
      assert.ok(r.error, `expected an error, got ${r.reference}`);
      assert.match(r.error, exp.error);
      return;
    }
    assert.ok(!r.error, r.error);
    if (exp.overview) { assert.ok(r.chapters && r.chapters.length > 10); return; }
    if (exp.pagesExact) { assert.equal(r.pages, exp.pagesExact); return; }
    const first = r.passages[0];
    const last = r.passages[r.passages.length - 1];
    const locOf = (p) => (/ (\d+(?:\.\d+)*) \(/.exec(p.citation) || [])[1];
    if (exp.slug) assert.equal(r.work.slug, exp.slug);
    if (exp.loc) assert.equal(locOf(first), exp.loc);
    if (exp.lastLoc) assert.equal(locOf(last), exp.lastLoc);
    if (exp.count) assert.equal(r.passages.length, exp.count);
    for (const pg of exp.pages || []) assert.ok(r.page_list.includes(pg), `page ${pg} not in ${r.pages}`);
    if (exp.note) assert.ok((r.notes || []).some((n) => exp.note.test(n)), JSON.stringify(r.notes));
    if (exp.recension) assert.ok(r.passages.every((p) => p.recension === exp.recension));
  });
}

test('claimed page that agrees', () => {
  assert.equal(f.resolve('AH 3.3.2 (ANF 1:415)').page_check.agrees, true);
});
test('claimed page that disagrees', () => {
  const r = f.resolve('AH 3.3.2 (ANF 1:300)');
  assert.equal(r.page_check.agrees, false);
});
test('Ignatius: both recensions on request', () => {
  const r = f.resolve('Ign. Smyrn. 8', { recension: 'both' });
  assert.deepEqual(r.passages.map((p) => p.recension), ['shorter', 'longer']);
});

// verify
test('verify: exact quotation, pinned to its page', () => {
  const r = f.verify('it is a matter of necessity that every Church should agree with this Church');
  assert.equal(r.status, 'exact');
  assert.deepEqual(r.matches[0].pages, ['415']);
});
test('verify: quotation across a page break', () => {
  const r = f.verify('that is, the faithful everywhere, inasmuch as the apostolical tradition');
  assert.equal(r.status, 'exact');
  assert.deepEqual(r.matches[0].pages, ['415', '416']);
});
test('verify: modernized wording is close, with the ANF wording returned', () => {
  const r = f.verify('See that you all follow the bishop, as Jesus Christ follows the Father');
  assert.ok(['close', 'loose'].includes(r.status), r.status);
  assert.match(r.matches[0].citation, /Smyrn/);
  assert.match(r.anf_wording, /ye all follow the bishop/);
});
test('verify: popular misquotation is not passed as exact', () => {
  const r = f.verify('The glory of God is man fully alive');
  assert.notEqual(r.status, 'exact');
});
test('verify: invented sentence is not found', () => {
  const r = f.verify('The bishop of Rome holds universal jurisdiction over every church in the world by divine right');
  assert.ok(['not_found', 'loose'].includes(r.status), r.status);
});
test('verify: Greek words are matched without accents', () => {
  const r = f.search('ευχαριστια');
  assert.ok(r.length > 0);
});

// search and scripture
test('ANF 2 back matter (subject indexes, CCEL indexes) is not imported as text', () => {
  const rows = db.prepare(`SELECT DISTINCT w.author, w.title FROM paragraphs p JOIN works w USING (work_id)
                           WHERE p.vol_id = 'anf02' AND (w.author LIKE '%Index%' OR w.title LIKE '%Index%')`).all();
  assert.deepEqual(rows, []);
  assert.equal(f.search('Alms', { author: 'Hermas' }).filter((p) => /^Alms, \d/.test(p.text)).length, 0);
});
test('ANF 3: chapter headings and title blocks are not Tertullian\'s text', () => {
  for (const ref of ['Test. anim. 1', 'Scorp. 1', 'Tert. Spect. 1', 'Tert. Scap. 1', 'Tert. Mart. 1', 'Ad Nat. 1.1', 'Adv. Marc. 1.1']) {
    const first = f.resolve(ref).passages[0];
    assert.equal(first.kind, 'text', ref);
    assert.ok(first.text.length > 100 && !/^(Chapter [IVXLC]+|[IVXLC]+\.$)/.test(first.text), `${ref}: ${first.text.slice(0, 60)}`);
  }
  const n = db.prepare(`SELECT count(*) AS n FROM paragraphs WHERE vol_id = 'anf03' AND kind = 'text'
                        AND (text LIKE 'Chapter %' OR text GLOB '[—]*' OR text LIKE '[Translated by%')`).get().n;
  assert.equal(n, 0);
});
test('ANF 4–5: headings, summaries and title blocks are not the authors\' text', () => {
  const n = db.prepare(`SELECT count(*) AS n FROM paragraphs WHERE vol_id IN ('anf04', 'anf05') AND kind = 'text'
                        AND (text LIKE 'Argument.—%' OR text LIKE 'Epistle %' AND length(text) < 20
                             OR text LIKE '(Author Uncertain.)' OR text GLOB '[—]*' OR text LIKE '[Translated by%')`).get().n;
  assert.equal(n, 0);
  const first = f.resolve('Cyprian, Ep. 62').passages[0];
  assert.match(first.text, /^1\. Cyprian to Cæcilius/);
});
test('NPNF1: headings, editors\' notes on letters and title blocks are not Augustine\'s text', () => {
  // Letter I opens with its salutation, not 'Letter I.' or '(a.d. 386.)'
  assert.match(f.resolve('Augustine, Ep. 1').passages[0].text, /^To Hermogenianus/);
  for (const ref of ['Conf. 8.1', 'Civ. Dei 1.1', 'Augustine, Trin. 1.1', 'Sermon 2', 'Serm. 52', 'In Ioh. tr. 1', 'En. Ps. 2']) {
    const first = f.resolve(ref).passages[0];
    assert.ok(!/^(Chapter|Book|Sermon|Tractate|Psalm|Letter) [\dIVXLC]+|^\[|^\(a\.d\./.test(first.text), `${ref}: ${first.text.slice(0, 60)}`);
  }
  const v = f.verify('our hearts are restless till they find rest in Thee');
  assert.equal(v.status, 'exact');
  assert.match(v.matches[0].citation, /Confessions 1\.1\.1 \(NPNF1 1:45\)/);
});

test('NPNF1: letters written to Augustine carry an authorship caution', () => {
  const r = f.resolve('Augustine, Ep. 72');   // from Jerome
  assert.equal(r.authorship.status, 'mixed');
  assert.match(r.authorship.note, /Jerome/);
});

test('search with author filter', () => {
  const r = f.search('succession bishops', { author: 'Irenaeus', limit: 5 });
  assert.ok(r.length > 0 && r.every((p) => /Iren/.test(p.citation)));
});
test('scripture: John 1:14 with links to the footnote marker', () => {
  const r = f.scripture('John 1:14', { directOnly: true });
  assert.ok(r.count >= 10);
  assert.ok(r.citations.every((c) => /#fna_/.test(c.link) || c.relation === 'inline'));
});
test('scripture: a backwards range is refused', () => {
  assert.match(f.scripture('John 1:14-12').error, /runs backwards/);
});
test('scripture: Bible reference forms', () => {
  assert.deepEqual(parseBibleRef('Jn 1.14'), { book: 'JHN', lo: 1014, hi: 1014 });
  assert.deepEqual(parseBibleRef('1 Cor 15:3-5'), { book: '1CO', lo: 15003, hi: 15005 });
  assert.deepEqual(parseBibleRef('Ps 22'), { book: 'PSA', lo: 22000, hi: 22999 });
  assert.deepEqual(parseBibleRef('Matt 5:3-7:27'), { book: 'MAT', lo: 5003, hi: 7027 });
  assert.deepEqual(parseBibleRef('II Tim 3:16'), { book: '2TI', lo: 3016, hi: 3016 });
  assert.deepEqual(parseBibleRef('3 Esdras 4:37'), { book: '1ES', lo: 4037, hi: 4037 });
  assert.deepEqual(parseBibleRef('4 Ezra 14:44'), { book: '2ES', lo: 14044, hi: 14044 });
});
test('scripture: references printed in Pearse texts (printed_refs.py)', () => {
  const r = f.scripture('John 1:14', { directOnly: true, limit: 1000 });
  const pearse = r.citations.filter((c) => /tertullian\.org/.test(c.link));
  assert.ok(pearse.some((c) => /Demonstration of the Apostolic Preaching 31 \(Robinson 1920:98\)/.test(c.citation)), pearse.map((c) => c.citation).join('; '));
  // 'Ps. lxxxix. (lxxxviii.) 30 ff.': the Greek Psalter's number in brackets, the verse after it
  assert.ok(f.scripture('Ps 89:30').citations.some((c) => /Philocalia/.test(c.citation)));
});
test('scripture: Esdras footnotes CCEL left unparsed', () => {
  const cites = (p) => f.scripture(p).citations.map((c) => c.citation);
  // 'Esdras iv. 38-40' (anf05 scripture_labels), '3 Esdras iv. 37, 41, 47' (the Vulgate's number), '1 Esdr' (whole book)
  const guards = cites('1 Esdras 4:38');
  assert.ok(guards.some((c) => /Cyprian, The Epistles of Cyprian 73\.9 \(ANF 5:389\)/.test(c)), guards.join('; '));
  assert.ok(cites('1 Esdras 4:47').some((c) => /Commentary on the Gospel of John 6\.1 \(ANF 9:349\)/.test(c)));
  assert.ok(cites('1 Esdras 4:41').some((c) => /Nisibene Hymns 9\.14/.test(c)));
  // 'Ezra xiv. 44', the fourth book of Ezra, which CCEL parsed as Ezra; 'Esdras 7.35' (npnf206 scripture_labels)
  assert.ok(cites('2 Esdras 14:44').some((c) => /Church History 3\.10\.1/.test(c)));
  assert.equal(f.scripture('Ezra 14:44').count, 0);
  assert.ok(cites('2 Esdras 7:35').some((c) => /Against Vigilantius 6/.test(c)));
});

// authorship cautions: spurious, pseudepigraphal and disputed works say so wherever they are returned
test('authorship: spurious work carries a caution', () => {
  const r = f.resolve('Hortatory Address 1');
  assert.equal(r.authorship.status, 'spurious');
  assert.match(r.authorship.advice, /research who wrote this/);
});
test('authorship: Pseudo- authors get a default caution', () => {
  assert.equal(f.resolve('Clem. Hom. 3.4').authorship.status, 'pseudepigraphal');
  assert.match(f.resolve('Ps.-Hipp. De Consummatione Mundi 2').authorship.note, /doubtful or spurious/);
});
test('authorship: Ignatius shorter recension has none, longer has one', () => {
  assert.equal(f.resolve('Ign. Eph. 1').authorship, undefined);
  assert.equal(f.resolve('Ign. Eph. 1', { recension: 'longer' }).authorship.status, 'mixed');
});
test('authorship: Perpetua is filed under Anonymous', () => {
  const r = f.resolve('Perpetua 1');
  assert.match(r.reference, /^Anonymous, The Passion of the Holy Martyrs Perpetua/);
  assert.equal(r.authorship.status, 'anonymous');
});
test('authorship: genuine works carry none', () => {
  assert.equal(f.resolve('AH 3.3.2').authorship, undefined);
});
test('authorship: search hits and list_works carry it', () => {
  assert.ok(f.search('Perpetua Felicitas').some((h) => h.authorship));
  assert.ok(f.listWorks().some((w) => w.slug === 'the-epistle-of-barnabas' && w.authorship));
});
test('authorship: a citation under the traditional author still finds the refiled work', () => {
  const r = f.resolve('Tertullian, Pass. Perp. 1');
  assert.match(r.reference, /^Anonymous/);
  assert.ok(r.notes.some((n) => /filed under Anonymous/.test(n)));
  assert.match(f.resolve('Cyprian, De Spectaculis 1').reference, /^Pseudo-Cyprian, On the Public Shows/);
  assert.match(f.resolve('Irenaeus, Dial. 1').error, /no work/);   // a genuine work of another author is not borrowed
});

// ---- Roger Pearse's Additional Texts (pearse_to_thml.py)
test('Pearse: Macarius Magnes, Apocriticus 4.6-7 (the Apocalypse of Peter)', () => {
  const r = f.resolve('Macarius Magnes, Apocriticus 4.6-7');
  assert.equal(r.passages[0].citation, 'Macarius Magnes, Apocriticus 4.6 (Crafer 1919:129)');
  assert.equal(r.pages, 'Crafer 1919:129–131');
  assert.equal(r.passages[0].link, 'https://www.tertullian.org/fathers/macarius_apocriticus.htm#p129');
  assert.ok(r.passages.every((p) => p.scan_urls.every((u) => u === null)));   // no scans
  assert.match(r.passages[0].text, /^By way of giving plenty of such sayings/);
  assert.ok(r.notes.some((n) => /summary, in square brackets/.test(n)));
  assert.equal(f.resolve('Apocr. IV.6').passages[0].citation, r.passages[0].citation);
});
test('Pearse: a chapter whose text runs on in its heading (Apocriticus 2.9)', () => {
  assert.match(f.resolve('Macarius Magnes 2.9').passages[0].text, /^Come now, let us also make clear/);
});
test("Pearse: the translator's bracketed summary is not the author's text", () => {
  assert.equal(f.verify('The earth shall present all men to God in the day of judgment').status, 'exact');
  assert.notEqual(f.verify('the passing away of heaven and earth is through no fault of theirs').status, 'exact');
});
test('Pearse: SPIonic Greek is converted to Unicode', () => {
  const n = db.prepare("SELECT count(*) AS n FROM paragraphs WHERE vol_id='pearse01' AND text LIKE '%οὐσία%'").get().n;
  assert.ok(n > 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM paragraphs WHERE vol_id='pearse01' AND text GLOB '*[a-z]0[a-z]*'").get().n, 0);
});
test('Pearse: Photius, Bibliotheca, by codex (Freese 1920, unpaged)', () => {
  const r = f.resolve('Photius, cod. 126');
  assert.equal(r.passages[0].citation, 'Photius, Bibliotheca 126 (Freese 1920:cod. 126)');
  assert.equal(r.passages[0].link, 'https://www.tertullian.org/fathers/photius_03bibliotheca.htm#126');
  assert.match(r.passages[0].text, /^Read the little book containing Clement's two Epistles/);
  assert.equal(f.resolve('Photius 56').passages[0].citation.replace(/ \(.*/, ''), 'Photius, Bibliotheca 56');   // no anchor on the page
  assert.match(f.resolve('Photius, Bibliotheca 0').passages[0].text, /^Photius, to his beloved brother Tarasius/);
});
test("Pearse: Photius cod. 232 is in the other volume (Harnack's translation)", () => {
  const r = f.resolve('Phot. Bibl. cod. 232');
  assert.equal(r.passages[0].citation, 'Photius, Bibliotheca 232 (Harnack 1923:206)');
  const v = f.verify('Hippolytus and Irenaeus say that the Epistle of Paul to the Hebrews is not by him');
  assert.equal(v.status, 'exact');
  assert.equal(v.matches[0].citation, 'Photius, Bibliotheca 232 (Harnack 1923:212)');
  assert.equal(v.matches[0].link, 'https://www.tertullian.org/fathers/harnack_stephen_gobar.htm#p212');
  // Harnack's own discussion is editorial
  assert.ok(!(f.verify('Gobarus is thus independent of Eusebius').matches || []).some((m) => /^Photius/.test(m.citation)));
});
test("Pearse: Jerome's Letter 120, which NPNF lacks", () => {
  const r = f.resolve('Jerome, Letter 120 11');
  assert.equal(r.passages[0].citation, 'Jerome, The Letters of St. Jerome 120.11 (Snapp 2009:online)');
  assert.match(r.passages[0].text, /^What is the meaning of these words of the Apostle Paul/);
  // the NPNF letters are untouched, and not said to be in the Pearse volumes
  const t = f.resolve('Jerome, Ep. 22.30');
  assert.equal(t.passages[0].citation, 'Jerome, The Letters of St. Jerome 22.30 (NPNF2 6:35–36)');
  assert.ok(!(t.notes || []).some((n) => /Also in/.test(n)));
});
test('Pearse: Eusebius, Demonstratio, Praeparatio and Theophania (one file a book; notes at the foot of each)', () => {
  const de = f.resolve('Eus. Dem. Ev. 1.1');
  assert.equal(de.passages[0].citation, 'Eusebius of Caesarea, Demonstratio Evangelica 1.1 (Ferrar 1920:2–3)');
  assert.equal(de.passages[0].link, 'https://www.tertullian.org/fathers/eusebius_de_03_book1.htm#p2');
  assert.doesNotMatch(de.passages[0].text, /\{\d+\}/);   // the Greek edition's pages are left out
  // Ferrar's second volume starts again at page 1; book 9's second 'CHAPTER 11' is 14 (fixes)
  assert.match(f.resolve('Eusebius, Demonstratio Evangelica 6.13').passages[0].citation, /\(Ferrar 1920:ii\.13\)$/);
  assert.ok(f.resolve('Eusebius, DE 9.14').passages.length > 0);
  // Gifford's pages are not marked: the book and chapter stand in for them
  const pe = f.resolve('Eusebius, Praep. Ev. 8.2');
  assert.equal(pe.passages[0].citation, 'Eusebius of Caesarea, Praeparatio Evangelica 8.2 (Gifford 1903:8.2)');
  assert.equal(pe.passages[0].link, 'https://www.tertullian.org/fathers/eusebius_pe_08_book8.htm');
  assert.match(pe.passages[0].text, /Demetrius Phalereus was appointed over the king's library/);
  // Lee's numbered paragraphs are the only division below the book: cited as 4.12
  const th = f.resolve('Eus. Theoph. 4.12');
  assert.equal(th.passages[0].citation, 'Eusebius of Caesarea, Theophania 4.12 (Lee 1843:232–235)');
  assert.equal(f.resolve('Eusebius, Church History 3.25').passages[0].citation, 'Eusebius of Caesarea, Church History 3.25.1 (NPNF2 1:155)');
});
test('Pearse: Cyril of Alexandria on Luke (by sermon) and on John (by book and chapter)', () => {
  const lk = f.resolve('Cyril of Alexandria, Commentary on Luke 12');
  assert.equal(lk.passages[0].citation, 'Cyril of Alexandria, Commentary on Luke 12 (Payne Smith 1859:49)');
  assert.match(f.resolve('Cyr. Alex., Comm. Luc. 154').passages[0].citation, /Commentary on Luke 154 \(Payne Smith 1859:722\)$/);
  // a lemma (centred, in italics) is the text, not a heading
  const v = f.verify('You hypocrite! does not each one of you on the sabbath loose his ox or his ass');
  assert.equal(v.status, 'exact');
  assert.equal(v.matches[0].citation, 'Cyril of Alexandria, Commentary on Luke 96 (Payne Smith 1859:455)');
  const jn = f.resolve('Cyril of Alexandria, Commentary on John 1.1');
  assert.equal(jn.passages[0].citation, 'Cyril of Alexandria, Commentary on John 1.1 (LF 1874-85:11)');
  assert.match(f.resolve('Cyril of Alexandria, In Jo. 9.1').passages[0].citation, /\(LF 1874-85:ii\.264\)$/);   // Randell's volume
  // Origen's Commentary on John is still Origen's
  assert.match(f.resolve('Origen, Commentary on John 6.1').passages[0].citation, /^Origen, /);
});
test("Pearse: Ephrem's Prose Refutations, a discourse to a work, by Mitchell's pages", () => {
  const m = f.resolve('Ephrem, Against Marcion I');
  assert.equal(m.passages[0].citation, 'Ephraim the Syrian, Against Marcion I (Mitchell 1912-21:ii.xxiii)');
  assert.equal(m.passages[0].link, 'https://www.tertullian.org/fathers/ephraim2_2_marcion1.htm');
  assert.match(m.passages[0].text, /^To the true Scriptures of the Church/);
  assert.match(f.resolve("Ephraim, Against Bardaisan's Domnus").passages[0].citation, /\(Mitchell 1912-21:ii\.i\)$/);
  assert.match(f.resolve('Ephraim, Second Discourse to Hypatius').passages[0].citation, /\(Mitchell 1912-21:xxix\)$/);
  // the margin summaries are left out of the text
  assert.notEqual(f.verify('The Prison for Darkness not built from Darkness').status, 'exact');
});
test("Pearse: Ambrose's Letters (all 91, LF 1881) beside NPNF's selection", () => {
  const r = f.resolve('Ambrose, Ep. 21.4');
  assert.equal(r.passages[0].citation, 'Ambrose of Milan, Letters 21.4 (LF 1881:138–139)');
  assert.equal(r.passages[0].link, 'https://www.tertullian.org/fathers/ambrose_letters_03_letters21_30.htm#p138');
  assert.ok(r.notes.some((n) => /NPNF2 10 gives only a summary/.test(n)));
  // a letter NPNF has is still NPNF's, with a pointer to the other translation
  const n = f.resolve('Ambrose, Letter 18');
  assert.match(n.passages[0].citation, /\(NPNF2 10:/);
  assert.ok(n.notes.some((x) => /Also in LF 1881/.test(x)));
  assert.match(f.resolve('Ambrose, Ep. 7').passages[0].citation, /^Ambrose of Milan, Letters 7 \(LF 1881:20\)/);
});
test('Pearse: Optatus, Philoxenus and Severus of Antioch', () => {
  const o = f.resolve('Optatus 2.2');
  assert.equal(o.passages[0].citation, 'Optatus, Against the Donatists 2.2 (Vassall-Phillips 1917:64)');
  assert.match(f.resolve('Opt. Contra Parm. 1.10').passages[0].citation, /^Optatus, Against the Donatists 1\.10 /);
  // one discourse to a file, no anchors (page_chapters)
  assert.match(f.resolve('Philoxenus, Discourse 4').passages[0].citation, /^Philoxenus, Discourses 4 \(Budge 1894:69/);
  assert.match(f.resolve('Severus of Antioch, Letter 37').passages[0].citation, /A Collection of Letters 37 \(Brooks 1915-20:120/);
  const h = f.verify('Our Law, O Antiochus, is verily The Law');
  assert.equal(h.status, 'exact');
  assert.equal(h.matches[0].citation, 'Severus of Antioch, Homily 52, On the Maccabees 5 (Barnes 1895:xvii-xxxiv)');
  // Sulpitius Severus is still himself
  assert.match(f.resolve('Sulpicius Severus, Life of St. Martin 1').passages[0].citation, /^Sulpitius Severus/);
});
test('Pearse: Evagrius, Ecclesiastical History (Walford 1846), by book and chapter', () => {
  const e = f.resolve('Evagrius, HE 4.39');
  assert.equal(e.passages[0].citation, 'Evagrius Scholasticus, Ecclesiastical History 4.39 (Walford 1846:241–242)');
  assert.match(e.passages[0].text, /^AT that time Justinian, abandoning the right road/);
  assert.equal(e.passages[0].link, 'https://www.tertullian.org/fathers/evagrius_4_book4.htm#p241');
  // book 1's preface is chapter 0; the transcription's 'CHAPTER X' in book 5 is 13 (fixes)
  assert.match(f.resolve('Evagrius Scholasticus, Ecclesiastical History 1.0').passages[0].text, /^EUSEBIUS PAMPHILI/);
  assert.match(f.resolve('Evagr. Hist. Eccl. 5.13').passages[0].text, /^ABOUT this time Justin, by the advice of Sophia/);
  // book 6 starts on p. 284: its first mark, printed |284, is 285
  assert.equal(f.resolve('Evagrius 6.1').passages[0].citation, 'Evagrius Scholasticus, Ecclesiastical History 6.1 (Walford 1846:284–286)');
  // Eusebius' and Socrates' HE are still theirs
  assert.match(f.resolve('Socrates, HE 1.1').passages[0].citation, /^Socrates Scholasticus/);
});
test('Pearse: Palladius, Lausiac History (Clarke 1918), by chapter and Butler\'s sections printed inside the paragraphs', () => {
  const h = f.resolve('Palladius, Hist. Laus. 38.10');
  assert.equal(h.passages.length, 1);
  assert.equal(h.passages[0].citation, 'Palladius, Lausiac History 38.10 (Clarke 1918:136)');
  assert.match(h.passages[0].text, /^\[10\] Having lived there two years/);
  // printed [14] between [10] and [12] (fixes)
  assert.match(f.resolve('Palladius, Lausiac History 38.11').passages[0].text, /^\[11\] The demon of fornication/);
  // chapter 0: the Preface and the Letter to Lausus whole, then the Prologue's sections
  const p = f.resolve('Pall. HL prol. 2');
  assert.equal(p.passages.length, 1);
  assert.match(p.passages[0].text, /^\[2\] it seemed good to me also/);
  assert.equal(f.verify('So having come to Rome he inquired who was a great ascetic').matches[0].citation,
    'Palladius, Lausiac History 37.12 (Clarke 1918:131)');
});
test('Pearse: Palladius, Dialogue on the Life of Chrysostom (Moore 1921), notes on a page not named _fn', () => {
  const d = f.resolve('Palladius, Dialogus 2');
  assert.equal(d.passages[0].citation, 'Palladius, Dialogue on the Life of Chrysostom 2 (Moore 1921:10)');
  assert.match(d.passages[0].text, /^"To my Lord the reverend and most holy Bishop Innocent/);
  assert.match(f.resolve('Pall. Dial. de vita Chrys. 5').passages[0].citation, /^Palladius, Dialogue on the Life of Chrysostom 5 \(Moore 1921:37/);
  // the notes are on palladius_dialogus_03_footnotes.htm; the mark of p. 26 is in superscript (fixes)
  assert.ok(db.prepare("SELECT count(*) n FROM paragraphs WHERE vol_id = 'pearse29' AND kind = 'note'").get().n >= 679);
  assert.ok(db.prepare("SELECT 1 FROM pages WHERE vol_id = 'pearse29' AND page = '26'").get());
  // a bare 'Dial.' is still Justin's
  assert.match(f.resolve('Dial. 81').passages[0].citation, /^Justin Martyr, Dialogue with Trypho 81/);
});
test('Pearse: Nestorius, Bazaar of Heracleides (Driver-Hodgson 1925), by book, part and section, and the Syriac fragments', () => {
  const b = f.resolve('Nestorius, Bazaar 1.1.45');
  assert.equal(b.passages[0].citation, 'Nestorius, The Bazaar of Heracleides 1.1.45 (Driver-Hodgson 1925:36)');
  assert.match(b.passages[0].text, /^45\. Concerning this: that if the union of God/);
  // a section after a mark of Bedjan's page: '/ 44.'
  assert.match(f.resolve('Nestorius, Bazaar 1.1.44').passages[0].text, /^\/ 44\. Concerning this/);
  // Book II, Part I starts on p. 186 as in the book, not at Pearse's file (p. 131), which is still Book I, Part III
  assert.match(f.resolve('Driver-Hodgson 1925:131').passages[0].citation, /^Nestorius, The Bazaar of Heracleides 1\.3 /);
  assert.match(f.resolve('Liber Heraclidis 2.1').passages[0].citation, /\(Driver-Hodgson 1925:186/);
  // the numbered list of calamities in Book II, Part II is not sections
  assert.equal(db.prepare("SELECT count(*) n FROM paragraphs WHERE vol_id = 'pearse30' AND book = 2 AND section IS NOT NULL").get().n, 0);
  // the appendix, Loofs' Syriac fragments, is a work of its own
  assert.equal(f.verify('They say that Christ is God alone, and behold! God is the Trinity').matches[0].citation,
    'Nestorius, Fragments (Driver-Hodgson 1925:385)');
});
test('Pearse: Theodore of Mopsuestia (attributed), Prologue to Acts (von Dobschütz 1898)', () => {
  const p = f.resolve('Theod. Mops. Prol. Act. 3');
  assert.equal(p.passages[0].citation, 'Theodore of Mopsuestia, Prologue to the Commentary on Acts 3 (von Dobschütz 1898:364–365)');
  assert.match(p.passages[0].text, /^III\. \(1\) On this account the blessed Luke/);
  assert.equal(p.authorship.status, 'disputed');
});
test('Pearse: John of Ephesus, Ecclesiastical History Part 3 (Payne Smith 1860), by John\'s book and chapter', () => {
  // Payne Smith moves chapters between books: 5.1 is in his book 1, and the link goes to that page
  const p = f.resolve('Joh. Eph. HE 5.1');
  assert.equal(p.passages[0].citation, 'John of Ephesus, Ecclesiastical History, Part 3 5.1 (Payne Smith 1860:52–54)');
  assert.equal(p.passages[0].link, 'https://www.tertullian.org/fathers/ephesus_1_book1.htm#p52');
  assert.ok(p.notes.some((n) => /^The third part \(AD 571-585\)/.test(n)));
  assert.equal(f.resolve('John of Ephesus, Eccl. Hist. 4.7').passages[0].citation,
    'John of Ephesus, Ecclesiastical History, Part 3 4.7 (Payne Smith 1860:253–256)');
  // marks misprinted in the transcription, corrected from the contents: 3.40 (printed II. 40), 2.51 (II. 42)
  assert.match(f.resolve('John of Ephesus 3.40').passages[0].text, /^\[III\. 40\.\] For the affairs of the empire/);
  assert.match(f.resolve('John of Ephesus 2.51').passages[0].text, /^\[II\. 51\.\] The vanity of his heart/);
  assert.match(f.resolve('John of Ephesus 2.42').passages[0].text, /The great sorrow of Paul also deserves/);
  // a mark in mid-paragraph starts the chapter: 1.23
  assert.match(f.resolve('John of Ephesus 1.23').passages[0].text, /^\[I\. 23\.\] The discussion lasted thirty-three days/);
  // 2.3 is John's chapter (p. 86), not Payne Smith's earlier summary of it (editorial)
  const s = f.resolve('John of Ephesus 2.3');
  assert.equal(s.passages.length, 1);
  assert.equal(s.passages[0].citation, 'John of Ephesus, Ecclesiastical History, Part 3 2.3 (Payne Smith 1860:86–88)');
  // lost chapters
  assert.match(f.resolve('John of Ephesus 6.37').error, /no such passage/);
  assert.equal(f.verify('the king of the powerful people of the Alodaei').matches[0].citation,
    'John of Ephesus, Ecclesiastical History, Part 3 4.53 (Payne Smith 1860:325)');
  // Evagrius keeps his own Ecclesiastical History
  assert.match(f.resolve('Evagrius, HE 4.39').passages[0].citation, /^Evagrius Scholasticus/);
});
test('Pearse: Zachariah of Mitylene (Pseudo-Zachariah), Syriac Chronicle (Hamilton-Brooks 1899)', () => {
  const p = f.resolve('Zach. Rhet. HE 3.1');
  assert.equal(p.passages[0].citation, 'Zachariah of Mitylene, Syriac Chronicle 3.1 (Hamilton-Brooks 1899:41)');
  assert.equal(p.passages[0].link, 'https://www.tertullian.org/fathers/zachariah03.htm#p41');
  assert.match(p.passages[0].text, /^Since it is acceptable unto you, and desired by you, Christ-loving Eup/);
  assert.ok(p.notes.some((n) => /^An anonymous Syriac compilation \(AD 568\/9\)/.test(n)));
  assert.equal(f.resolve('Ps.-Zach. 9.18').passages[0].citation, 'Zachariah of Mitylene, Syriac Chronicle 9.18 (Hamilton-Brooks 1899:264)');
  // the chapter titles are headings: 3.2's text starts after its title
  assert.match(f.resolve('Zachariah of Mitylene, Chronicle 3.2').passages[0].text, /^The Synod having received such an end/);
  // book 10's lost chapters 6-8 come from Michael the Syrian's fragments, cited as 10.6
  assert.match(f.resolve('Zachariah Rhetor 10.6').passages[0].text, /^In the eleventh year of Justinian/);
  // book 2's chapter 1 (the Seven Sleepers) is left out by the translators
  assert.match(f.resolve('Zachariah Rhetor 2.1').error, /no such passage/);
  assert.equal(f.verify('Ptolemy Philadelphus, king of Egypt').matches[0].citation, 'Zachariah of Mitylene, Syriac Chronicle 12.7 (Hamilton-Brooks 1899:325)');
  // the generic aliases (Chronicle, HE) do not take other authors' citations
  assert.match(f.resolve('Eusebius, Chron. 1').error, /no work 'chron' by Eusebius/);
  assert.match(f.resolve('Socrates, HE 1.1').passages[0].citation, /^Socrates Scholasticus/);
});
test('Pearse: Pseudo-Dionysius the Areopagite (Parker 1897, 1899), by chapter and section', () => {
  const p = f.resolve('Dionysius the Areopagite, DN 4.7');
  assert.equal(p.passages[0].citation, 'Pseudo-Dionysius the Areopagite, On the Divine Names 4.7 (Parker 1897:39–42)');
  assert.equal(p.passages[0].link, 'https://www.tertullian.org/fathers/areopagite_03_divine_names.htm#p39');
  assert.ok(p.notes.some((n) => /^Written about AD 500 in Syria under the name of Dionysius/.test(n)));
  assert.equal(f.resolve('Dion. Areop. De div. nom. 4.35').passages[0].citation, 'Pseudo-Dionysius the Areopagite, On the Divine Names 4.35 (Parker 1897:71–73)');
  assert.equal(f.resolve('Dionysius the Areopagite, MT 1.3').passages[0].citation, 'Pseudo-Dionysius the Areopagite, Mystic Theology 1.3 (Parker 1897:131–133)');
  assert.match(f.resolve('Ps.-Dion. Ep. 9.1').passages[0].text, /^I do not know, O excellent Titus/);
  // vol. 2 has its own pages: the Celestial Hierarchy starts again at 1
  assert.equal(f.resolve('Ps.-Dion. Ar., CH 7.2').passages[0].citation, 'Pseudo-Dionysius the Areopagite, The Celestial Hierarchy 7.2 (Parker 1899:26)');
  // the Ecclesiastical Hierarchy by chapter, part and section; chapter 1 has no parts
  assert.equal(f.resolve('Pseudo-Dionysius, EH 3.3.7').passages[0].citation, 'Pseudo-Dionysius the Areopagite, The Ecclesiastical Hierarchy 3.3.7 (Parker 1899:97–100)');
  assert.match(f.resolve('Dionysius the Areopagite, EH 1.3').passages[0].text, /^Every Hierarchy, then, is, according to our august tradition/);
  assert.match(f.resolve('Pseudo-Dionysius, EH 2.1').passages[0].text, /^We have, then, reverently affirmed/);
  assert.equal(f.resolve('Dionysius the Areopagite, Liturgy').passages[0].citation, 'Pseudo-Dionysius the Areopagite, Liturgy of St Dionysius (Parker 1897:187)');
  // the other Dionysii keep their own works
  assert.match(f.resolve('Dionysius of Alexandria 1').error, /which work of Dionysius of Alexandria/);
});
test('Pearse: Cosmas Indicopleustes, Christian Topography (McCrindle 1897), by book', () => {
  const p = f.resolve('Cosmas Indicopleustes, Christian Topography 2');
  assert.equal(p.passages[0].citation, 'Cosmas Indicopleustes, Christian Topography 2 (McCrindle 1897:23–26)');
  assert.equal(p.passages[0].link, 'https://www.tertullian.org/fathers/cosmas_02_book2.htm');   // its first page has no mark
  // the drop-cap letter is restored and the opening kept
  assert.match(p.passages[0].text, /^HOW long I put off the composition of my work/);
  assert.ok(p.notes.some((n) => /Montfaucon's columns \(Migne, PG 88\)/.test(n)));
  assert.match(f.resolve('Cosmas, Top. Chr. 11').passages[0].text, /^THIS animal is called the rhinoceros/);
  // the supplication and prologues are book 0; Pearse's own translation of the contents is left out
  assert.match(f.resolve('Cosmas 0').passages[0].text, /^\[113\] This book, which embraces the whole world/);
  assert.ok(!(f.verify('Against those who want to be Christian, but believe and profess, like those outside, that heaven is spherical').matches || [])
    .some((m) => /^Cosmas/.test(m.citation)));
});
test('Pearse: Philostorgius, Ecclesiastical History (Walford 1855), Photius\' epitome, by book and chapter', () => {
  const p = f.resolve('Philostorgius, HE 7.3');
  assert.equal(p.passages[0].citation, 'Philostorgius, Ecclesiastical History 7.3 (Walford 1855:475–476)');
  assert.match(p.passages[0].text, /^CHAP\. 3\. -- Concerning an image of our Saviour/);
  assert.ok(p.notes.some((n) => /survives only in the epitome Photius made/.test(n)));
  assert.match(f.resolve('Philostorgius 1.1').passages[0].text, /the two books which are commonly called those of the Maccabees/);
  // mistyped chapter numbers corrected: 3.1 ('l.'), 10.12 ('1.2.')
  assert.match(f.resolve('Philost. H.E. 3.1').passages[0].text, /^CHAP\. 1\.--Philostorgius says that Constans/);
  assert.match(f.resolve('Philostorgius 10.12').passages[0].text, /the fast of the fourth and sixth days of the week/);
  // Photius' preface is chapter 0; the Suda's fragments are a work of their own; Pearse's note of 2002 is left out
  assert.match(f.resolve('Philostorgius 0').passages[0].text, /^The History composed by this author was comprised in twelve books/);
  assert.match(f.resolve('Philostorgius, Fragments').passages[0].citation, /^Philostorgius, Fragments \(Walford 1855:/);
  assert.ok(!(f.verify('I believe a new translation of Philostorgius into English is planned').matches || []).length);
});
test('Pearse: Possidius, Life of St. Augustine (Weiskotten 1919), by chapter', () => {
  const p = f.resolve('Possidius, Vita Augustini 1');
  assert.equal(p.passages[0].citation, 'Possidius, Life of St. Augustine 1 (Weiskotten 1919:41–43)');
  assert.match(p.passages[0].text, /^Augustine was born in the African province, in the city of Tagaste/);
  assert.ok(p.notes.some((n) => /bishop of Calama who was Augustine's friend/.test(n)));
  // the preface is chapter 0; the English is on the odd pages
  assert.match(f.resolve('Possid. V. Aug. 0').passages[0].citation, /\(Weiskotten 1919:39–41\)$/);
  assert.match(f.resolve('Possidius 31').passages[0].text, /^Now the holy man in his long life/);
});
test('Pearse: Eugippius, Life of St. Severinus (Robinson 1914), by chapter; Paschasius\' answer a work of its own', () => {
  const p = f.resolve('Eugippius, Vita Severini 7');
  assert.equal(p.passages[0].citation, 'Eugippius, Life of St. Severinus 7 (Robinson 1914:45–46)');
  assert.match(p.passages[0].text, /^Among such visitants was Odoacer/);
  assert.ok(p.notes.some((n) => /the apostle of Noricum/.test(n)));
  // the letter to Paschasius, with the table of chapters, is chapter 0
  assert.match(f.resolve('Eugipp. V. Sev. 0').passages[0].text, /^To the holy and venerable Deacon Paschasius/);
  const l = f.resolve('Paschasius, Letter to Eugippius');
  assert.match(l.passages[0].citation, /^Paschasius, Letter to Eugippius \(Robinson 1914:111/);
});
test('Pearse: Joshua the Stylite, Chronicle (Wright 1882), by chapter; the ascription doubted in its note', () => {
  const p = f.resolve('Joshua the Stylite 54');
  assert.equal(p.passages[0].citation, 'Joshua the Stylite, Chronicle 54 (Wright 1882:43–44)');
  assert.match(p.passages[0].text, /^LIV\. Then Kawad let Rufinus go/);   // the anchor opens the chapter's text
  assert.ok(p.notes.some((n) => /Its author is not known/.test(n)));   // no authorship entry: its generic aliases would take others' chronicles
  assert.match(f.resolve('Ps.-Joshua the Stylite, Chronicle 1').passages[0].text, /^I\. I have received the letter of your God-loving holiness/);
  // the Bible's Joshua is not taken for him
  assert.ok(f.resolve('Joshua 7').error);
});
test('Pearse: Salvian, On the Government of God (Sanford 1930), a book to a page, by book and chapter', () => {
  const p = f.resolve('Salvian, Gov. 4.13');
  assert.equal(p.passages[0].citation, 'Salvian of Marseilles, On the Government of God 4.13 (Sanford 1930:120)');
  assert.match(p.passages[0].text, /^13\. I know it seems to most men intolerable/);
  assert.match(f.resolve('Salv. De gub. Dei 7.15').passages[0].link, /salvian_gov_07_book7\.htm#p208$/);
  // the preface to Salonius is chapter 0; the contents at the head of each page are left out
  assert.match(f.resolve('Salvian 0').passages[0].text, /^TO THE HOLY BISHOP SALONIUS/);
  assert.match(f.resolve('Salvian 1.1').passages[0].text, /^1\. By certain men God is said to be careless/);
});
test('Pearse: Gregory the Great, Dialogues (Gardner 1911), a book to a page, by book and chapter', () => {
  const p = f.resolve('Gregory the Great, Dial. 2.35');
  assert.equal(p.passages[0].citation, 'Gregory the Great, Dialogues 2.35 (Gardner 1911:96)');
  assert.match(p.passages[0].text, /^At another time, Servandus, the Deacon/);
  assert.equal(f.resolve('Gregory the Great, Vita Benedicti 2.33').passages[0].citation, 'Gregory the Great, Dialogues 2.33 (Gardner 1911:94)');
  // each book's opening talk is chapter 0; book 1 is a book like the rest
  assert.match(f.resolve('Gregory the Great, Dial. 1.0').passages[0].text, /^Being upon a certain day too much over-charged/);
  // a bare 'Dial.' is still Justin's: a Pearse volume does not take a title from the Fathers
  const d = f.resolve('Dial. 81');
  assert.match(d.passages[0].citation, /^Justin Martyr, Dialogue with Trypho 81/);
  assert.ok(d.notes.some((n) => /Gregory the Great, Dialogues/.test(n)));
  // his other works keep their aliases
  assert.match(f.resolve('Gregory the Great, Moralia 1.1').passages[0].citation, /^Gregory the Great, Morals on the Book of Job/);
});
test('Pearse: Sidonius Apollinaris, Letters (Dalton 1915), by book, letter and section; volume 2 paged ii.', () => {
  const p = f.resolve('Sidonius, Ep. 7.6.4');
  assert.equal(p.passages[0].citation, 'Sidonius Apollinaris, Letters 7.6.4 (Dalton 1915:ii.107)');
  assert.match(p.passages[0].text, /^\[4\] Neither a saint like you can fitly here discuss/);
  // a letter cited whole gives all its sections; book 1 is a book like the rest
  const l = f.resolve('Sid. Apoll. Ep. 1.2');
  assert.equal(l.passages[0].citation, 'Sidonius Apollinaris, Letters 1.2.1 (Dalton 1915:2)');
  assert.ok(l.passages.length > 10);
  assert.equal(f.resolve('Sidonius 4.1.1').passages[0].citation, 'Sidonius Apollinaris, Letters 4.1.1 (Dalton 1915:ii.3)');
});
test('Pearse: Cyril of Alexandria (Pusey 1881, LF 47), six works in one volume, some on several pages', () => {
  // the Five Tomes, a tome to a page, with no chapters: by tome, or by page
  const t = f.resolve('Cyril of Alexandria, Adv. Nest. 2');
  assert.match(t.passages[0].citation, /^Cyril of Alexandria, Five Tomes against Nestorius 2 \(Pusey 1881:38/);
  assert.match(t.passages[0].text, /^The tongue is a fire and an unruly evil/);   // not Pearse's title line or credit
  assert.equal(f.resolve('Cyril of Alexandria, Adv. Nest. (Pusey 1881:40)').passages[0].citation, 'Cyril of Alexandria, Five Tomes against Nestorius 2 (Pusey 1881:39–41)');
  assert.equal(f.resolve('Cyril of Alexandria, Schol. Inc. 9').passages[0].citation, 'Cyril of Alexandria, Scholia on the Incarnation 9 (Pusey 1881:194)');
  // Against Theodore: two pages, books 2 and 3, whose ids do not clash with the Five Tomes' books
  assert.match(f.resolve('Cyril of Alexandria, C. Theod. 3.1').passages[0].text, /^Hear therefore from us too/);
  // a work whose page opens with its own page mark links to that page, not the volume's
  assert.match(f.resolve('Cyril of Alexandria, C. Syn. 0').passages[0].link, /cyril_against_synousiasts_01_text\.htm#p363$/);
  // a page of a long unnumbered work, with the work named: no false warning; the wrong work named is caught
  assert.ok(!(f.resolve('Cyril of Alexandria, Quod unus sit Christus (Pusey 1881:250)').notes || []).some((n) => /is not the work/.test(n)));
  assert.ok(f.resolve('Cyril of Alexandria, Scholia (Pusey 1881:250)').notes.some((n) => /is not the work/.test(n)));
  // his other volumes keep their aliases
  assert.match(f.resolve('Cyril of Alexandria, Comm. Luke 1').passages[0].citation, /^Cyril of Alexandria, Commentary on Luke 1 \(Payne Smith 1859/);
});
test('Web: Gregory the Great, Morals on Job (LF 1844-50), cited by book and section', () => {
  const m = f.resolve('Gregory the Great, Moralia 12.4');
  assert.equal(m.passages[0].citation, 'Gregory the Great, Morals on the Book of Job 12.4 (LF 1844-50:12.4)');
  assert.equal(m.passages[0].link, 'https://www.lectionarycentral.com/GregoryMoralia/Book12.html');
  assert.match(m.passages[0].text, /^4\. In this place, Turn from him/);
  // the transcription's chapter marks are incomplete: a modern book.chapter.section citation drops the chapter
  const c = f.resolve('Greg. Magn., Mor. in Iob 10.15.29');
  assert.equal(c.passages[0].citation, 'Gregory the Great, Morals on the Book of Job 10.29 (LF 1844-50:10.29)');
  assert.ok(c.notes.some((n) => /^LF 1844-50 prints only the paragraph \(section\) numbers .* chapter 15 is left out/.test(n)));
  // section numbers mistyped in the transcription, corrected from the scans (Book 9's '58.' is 53)
  assert.match(f.resolve('Gregory the Great, Moralia 9.53').passages[0].text, /^53\. For there are two particulars/);
  // the preface is book 0; the dedicatory letter is a work of its own, its notes kept
  assert.equal(f.resolve('Gregory the Great, Moralia 0.3').passages[0].citation, 'Gregory the Great, Morals on the Book of Job 0.3 (LF 1844-50:pref.3)');
  const l = f.resolve('Gregory the Great, Ad Leandrum 3');
  assert.match(l.passages[0].text, /^III\. But be it known/);
  assert.equal(f.resolve('Gregory the Great, Epistle to Leander 1').passages[0].citation, 'Gregory the Great, Epistle to Leander 1 (LF 1844-50:ep.1)');
  assert.equal(f.linkSite('web01'), 'lectionarycentral.com');
});
test('Pearse: the Marcionite and Anti-Marcionite prologues (short, given whole)', () => {
  const m = f.resolve('Marcionite Prologues');
  assert.equal(m.passages.length, 7);   // the headings ('To the Galatians') are editorial
  assert.match(m.passages[0].text, /^Galatians are Greeks/);
  // a hyphenated title is one name, not a range
  const a = f.resolve('Anti-Marcionite Prologue');
  assert.equal(a.passages[0].citation, 'Anonymous, Anti-Marcionite Prologues (Pearse 2006:online)');
  assert.equal(a.passages.length, 3);
  assert.equal(f.verify('Luke was an Antiochene Syrian, a doctor by profession').status, 'exact');
  const r = f.resolve('Irenaeus, Adv. Haer. III.iii-iv');   // a Roman range still is one
  assert.equal(r.passages[r.passages.length - 1].citation.replace(/ \(.*/, ''), 'Irenæus, Against Heresies 3.4.3');
});
test("Pearse: the Doctrine of Addai (Phillips' complete text), and citing a Pearse volume by its label", () => {
  const v = f.verify('the Epistles of Paul, which Simon Peter sent us from the city of Rome');
  assert.equal(v.status, 'exact');
  assert.equal(v.matches[0].citation, 'Anonymous, The Teaching of Addæus the Apostle (Phillips 1876:44)');
  assert.equal(v.matches[0].link, 'https://www.tertullian.org/fathers/addai_2_text.htm#p44');
  // an unnumbered work, by the label's page; the label alone, as ANF 1:415 is cited
  for (const ref of ['Doctrine of Addai (Phillips 1876:44)', 'Phillips 1876:44']) {
    assert.match(f.resolve(ref).passages[0].citation, /\(Phillips 1876:43–44\)$/);
  }
  // the label picks the translation; a wrong page is reported
  assert.match(f.resolve('Jerome, Letter 120.11 (Snapp 2009)').passages[0].citation, /\(Snapp 2009:online\)$/);
  const pc = f.resolve('Photius, cod. 126 (Freese 1920:cod. 125)').page_check;
  assert.deepEqual([pc.claimed, pc.agrees], ['Freese 1920:cod. 125', false]);
  assert.match(f.resolve('Freese 1920:126').passages[1].text, /^Read the little book containing Clement/);
});
test('the Muratorian Fragment is its own work, not the third of the Fragments of Caius', () => {
  // ANF 5 prints three groups of fragments under Caius, each numbered from I; the Muratorian Fragment is the third
  const r = f.resolve('Muratorian Fragment');
  assert.equal(r.passages[0].citation.replace(/ \d+ \(.*/, ''), 'Anonymous, Muratorian Fragment');   // short: given whole
  assert.ok(r.passages.some((p) => /Acts of all the Apostles/.test(p.text)));
  assert.ok(r.passages.every((p) => p.link === 'https://ccel.org/ccel/schaff/anf05/anf05.v.iii.iii.html'));
  assert.match(f.resolve('Canon Muratorianus 3').passages[0].text, /^3\. As to the epistles of Paul/);
  assert.match(f.resolve('Caius, Fragments of Caius 3').passages[0].citation, /Against Proclus 3/);
});
test('groups printed as one work are numbered piece by piece (tools/numbering_restarts.py)', () => {
  const c = (ref) => f.resolve(ref).passages[0].citation.replace(/ \(.*/, '');
  // each of Pseudo-Isidore's 'Epistles of X' holds several letters: they are its books
  assert.equal(c('Pseudo-Isidore, Epistles of Callistus 2.3'), 'Pseudo-Isidore, The Epistles of Pope Callistus 2.3');
  assert.match(f.resolve('Sulpitius Severus, Dialogues 2.3').passages[0].citation, /Dialogues of Sulpitius Severus 2\.3/);
  // Peter of Alexandria's fragment 5 numbers its own paragraphs: they are its sections
  assert.equal(c('Peter of Alexandria, Fragments 5.2'), 'Peter of Alexandria, Fragments from the Writings of Peter 5.2');
  // Cyprian's list of heads does not take the chapters' numbers
  assert.equal(f.resolve('Cyprian, Exhortation to Martyrdom 3').passages.length, 1);
  // pieces that are works of their own
  assert.equal(c('Theodoret, Demonstrations by Syllogisms 1'), 'Theodoret, Demonstrations by Syllogisms 1.1');
  assert.equal(c('Augustine, Two Letters to Valentinus 1'), 'Augustine, Two Letters to Valentinus 1');
  assert.match(f.resolve('Pseudo-Clement, Clementine Homilies 1.1').passages[0].text, /^I Clement, being a Roman citizen/);
});
test("Pearse: Jerome's Biblical Prefaces, each a work of its own on its own page (Edgecomb 2006)", () => {
  const r = f.resolve('Prologus Galeatus');
  assert.equal(r.passages[0].citation, 'Jerome, Prologue to Kings (Prologus Galeatus) (Edgecomb 2006:Kings)');
  assert.equal(r.passages[0].link, 'https://www.tertullian.org/fathers/jerome_preface_kings.htm');
  assert.ok(r.notes.some((n) => /^The 'helmeted' prologue/.test(n)));   // a whole work carries its work note
  assert.equal(f.resolve('Jerome, Praef. in Evangelia').passages[0].link, 'https://www.tertullian.org/fathers/jerome_preface_gospels.htm');
  assert.equal(f.resolve('Jerome, Prologue to Paul').authorship.status, 'disputed');
  assert.match(f.resolve('Edgecomb 2006:kings').passages[0].citation, /Prologus Galeatus/);   // a label in any case
  assert.equal(f.verify('twenty-two books in the Old').matches[0].citation, 'Jerome, Prologue to Kings (Prologus Galeatus) (Edgecomb 2006:Kings)');
});
test("Pearse: Irenaeus' Demonstration (Robinson 1920) and Origen's Philocalia (Lewis 1911)", () => {
  // the Demonstration goes under ANF's Irenæus; chapter 25 runs on into 24 in the transcription and is split off
  assert.equal(f.resolve('Irenaeus, Epid. 25').passages[0].citation, 'Irenæus, The Demonstration of the Apostolic Preaching 25 (Robinson 1920:92–93)');
  assert.match(f.resolve('Irenaeus, Epid. 25').passages[0].text, /^25\. And when famine/);
  assert.equal(f.resolve('Irenaeus, Proof of the Apostolic Preaching 100').passages.length, 1);
  assert.equal(f.resolve('Irenaeus, Haer. 3.11.8').passages[0].citation, 'Irenæus, Against Heresies 3.11.8 (ANF 1:428–429)');
  const p = f.resolve('Origen, Philocalia 5.3').passages[0];
  assert.equal(p.citation, 'Origen, Philocalia 5.3 (Lewis 1911:37–38)');
  assert.equal(p.link, 'https://www.tertullian.org/fathers/origen_philocalia_02_text.htm#p37');
  assert.match(f.resolve('Origen, Philoc. 1.1').passages[0].text, /^1\. Inasmuch as/);   // the translator's diagram before it is editorial
});
test('Archive: the lists of apocryphal books in M. R. James (1924), linked to the scan of the page', () => {
  const r = f.resolve('Pseudo-Gelasius, Decretum Gelasianum 5');
  assert.equal(r.passages[0].citation, 'Gelasius, Decretum Gelasianum 5 (James 1924:22)');
  assert.equal(r.passages[0].link, 'https://archive.org/details/apocryphalnewtes0000mont/page/22/mode/1up');
  assert.deepEqual(r.passages[0].scan_urls, ['https://archive.org/details/apocryphalnewtes0000mont/page/22/mode/1up']);
  assert.equal(r.authorship.status, 'pseudepigraphal');
  assert.ok(r.notes.some((n) => /^Only chapter 5/.test(n)));
  // only chapter 5 is in James: say so, not 'it has 5 chapters'
  assert.match(f.resolve('Decretum Gelasianum 2').error, /only chapter 5 is here/);
  const s = f.resolve('Nicephorus, Stichometria');
  assert.equal(s.passages[0].citation, 'Nicephorus, Stichometry (James 1924:23)');
  assert.equal(s.authorship.status, 'misattributed');
  assert.equal(f.resolve('Pseudo-Athanasius, Synopsis').passages[0].citation, 'Athanasius, Synopsis of Scripture (James 1924:24)');
  assert.match(f.resolve('James 1924:23').passages[0].citation, /^Gelasius, Decretum Gelasianum 5 \(James 1924:23\)/);
  assert.equal(f.verify('Gospel under the name of Thomas which the Manichaeans use').matches[0].citation,
    'Gelasius, Decretum Gelasianum 5 (James 1924:22)');
});

test("links from River, which names a division or paragraph but not its page, go to that page on the volume's own site", () => {
  const vol = (series, n) => f.q('SELECT vol_id FROM {p}volumes WHERE series=? AND vol_num=?').get(series, n).vol_id;
  assert.equal(f.link('archive01', { div_id: 'w1.c5' }), 'https://archive.org/details/apocryphalnewtes0000mont/page/22/mode/1up');
  assert.equal(f.linkSite('archive01'), 'archive.org');
  // a division's first_page is the page before where Pearse's codex mark follows the heading: use its first paragraph's
  assert.equal(f.link(vol('Pearse', 2), { div_id: 'ii.c126' }), 'https://www.tertullian.org/fathers/photius_03bibliotheca.htm#126');
  assert.equal(f.link(vol('Pearse', 11), { div_id: 'ii.c25' }), 'https://www.tertullian.org/fathers/irenaeus_02_proof.htm#p92');
  assert.equal(f.linkSite(vol('Pearse', 11)), 'tertullian.org');
  assert.equal(f.link('anf01', { div_id: 'ix.iv.xii' }), 'https://ccel.org/ccel/schaff/anf01/anf01.ix.iv.xii.html');
  assert.equal(f.linkSite('anf01'), 'CCEL');
});

test("Clement's Adumbrations: four works under headings inside his Fragments (ANF 2), each cited by its epistle", () => {
  const j = f.resolve('Clement of Alexandria, Adumbrations on Jude');
  assert.equal(j.passages[0].citation, 'Clement of Alexandria, Comments on the Epistle of Jude (ANF 2:573)');
  assert.match(j.passages[0].text, /^Jude, who wrote the Catholic Epistle/);
  assert.equal(j.passages[0].link, 'https://ccel.org/ccel/schaff/anf02/anf02.vi.iv.ix.html');   // the Fragments' page
  const two = f.resolve('Clement of Alexandria, Comments on 2 John');
  assert.equal(two.passages.length, 2);
  assert.match(two.passages[0].text, /^The second Epistle of John, which is written to Virgins/);
  assert.equal(f.resolve('Clement of Alexandria, Adumbrations on 1 Peter').passages[0].citation,
    'Clement of Alexandria, Comments on the First Epistle of Peter (ANF 2:571)');
  // the rest of the Fragments go on under 'II.—Nicetas'
  assert.ok(!f.resolve('Clement of Alexandria, Fragments').passages.some((p) => /^Jude, who wrote/.test(p.text || '')));
});

test('the Pearse volumes marked excluded (US copyright) are not in the database', () => {
  const works = require('../../pearse_works.json');
  const excluded = Object.keys(works).filter((v) => works[v].excluded);
  for (const v of ['pearse04', 'pearse06', 'pearse24', 'pearse25', 'pearse26']) assert.ok(excluded.includes(v), v);
  for (const v of excluded) assert.equal(db.prepare('SELECT 1 FROM volumes WHERE vol_id = ?').get(v), undefined, v);
});
