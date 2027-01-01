import { describe, it, expect } from 'vitest'
import { buildWorkScope, cleanScopeText, mentionsPricing } from '@/lib/workScope'

describe('cleanScopeText', () => {
  // Texts taken from real quotes: [original, expected]
  const cases: [string, string][] = [
    ['יום עבודה בובקט - לפי סעיף דקל 60.030.0182', 'יום עבודה בובקט'],
    ['על פי סעיף דקל 51.040.0014\nציפוי מאחה באימולסיה בשיעור של 0.25 ק"ג', 'ציפוי מאחה באימולסיה בשיעור של 0.25 ק"ג'],
    ['שיקום (דקל 60.010.0120 — צוות רצפים)', 'שיקום'],
    ['יסודות בטון ב־30 (דקל 02.011.0025 + 02.086.0065)', 'יסודות בטון ב־30'],
    ['ריצוף גרניט פורצלן\nבמידות 60/60 ס"מ,\nמחיר יסוד  155 ש"ח/מ"ר', 'ריצוף גרניט פורצלן\nבמידות 60/60 ס"מ,'],
    ['נדבכי ראש ברוחב 40 ס"מ ובעובי 10 ס"מ במחיר יסוד לאבן 220 ש"ח/מ"א, לרבות עיגון האבן', 'נדבכי ראש ברוחב 40 ס"מ ובעובי 10 ס"מ, לרבות עיגון האבן'],
    ['קרצוף אספלט בעובי 2-5 ס"מ. המחיר הינו לשטח מעל 1000מ"ר', 'קרצוף אספלט בעובי 2-5 ס"מ.'],
    ['פיגום עד 10 מ\' (המחיר הינו למ"ר פיגום לחודש הראשון)', 'פיגום עד 10 מ\''],
    ['מסגרות חרש 22,800 ₪/טון + גילוון חם 3,300 ₪/טון. הרכבה מקורבת', 'הרכבה מקורבת'],
    ['המחיר אינו כולל אספקת חומרים.', 'העבודה אינה כוללת אספקת חומרים.'],
    ['מחיר הצוות אינו כולל חומר החיפוי.', 'העבודה אינה כוללת חומר החיפוי.'],
    ['הכנת זיון יסוד (דקל 60.010.0100) + מחיר חומר זיון ברזל', 'הכנת זיון יסוד + חומר זיון ברזל'],
    ['הצעת מחיר לפינוי עודפי פסולת', 'פינוי עודפי פסולת'],
    ['ההצעה כפופה לאישור המזמין ולתיאום גישה לאתר.\n\n*מחיר פאושלי*', 'העבודה כפופה לאישור המזמין ולתיאום גישה לאתר.'],
    ['תוספת להצעת מחיר מיום 28.09.26 על סך 110,000₪\nביטול קו 75', 'ביטול קו 75'],
    ['95% תשלום בהרכבה', ''],
    ['אמצעי ניקוז משלימים אינם כלולים בהצעה ויתומחרו בנפרד.', 'אמצעי ניקוז משלימים אינם כלולים בעבודה.'],
  ]
  it.each(cases)('%s', (before, after) => {
    expect(cleanScopeText(before)).toBe(after)
    expect(mentionsPricing(cleanScopeText(before))).toBe(false)
  })

  it('leaves professional text that only looks like pricing untouched', () => {
    for (const t of [
      'חפירת תעלות ועלייה עם קו 110',
      'באגר במשקל מעל 42 טון',
      'החזרת הדקלים הקטנים למקומם',
      'הנחת צנרת בעומק 1.75 מ\', שיפוע 2%',
      'שלב 1 יבוצע ב־28.09.26. החומרים על חשבון המזמין',
    ]) expect(cleanScopeText(t)).toBe(t)
  })

  it('renumbers a list after removing a line, and restarts with each list', () => {
    expect(cleanScopeText('באחריות המזמין:\n1. קיר נקי\n2. המחיר צמוד למדד\n3. דרכי גישה\n\nהחרגות:\n1. ללא בטון\n2. ללא חשמל'))
      .toBe('באחריות המזמין:\n1. קיר נקי\n2. דרכי גישה\n\nהחרגות:\n1. ללא בטון\n2. ללא חשמל')
  })
})

describe('buildWorkScope', () => {
  const quote = {
    quote_number: '01012027-01', client_name: 'לקוח', client_address: 'אילת', client_contact: 'חן',
    project_description: 'העתקת שוחה. מחירים לפי מחירון דקל.', exclusions: 'ההצעה אינה כוללת גינון.',
    payment_terms: 'שוטף + 73', manual_total: 98765, vat_percentage: 18,
    price_adjustments: [{ name: 'הנחת מכרז', percentage: 4.5 }],
    quote_items: [
      { item_number: 2, description: 'שוחה', unit: 'יח׳', quantity: '2.000', unit_price: '54321.00', notes: '', is_optional: true },
      { item_number: 1, description: 'חפירה', unit: 'מ״ק', quantity: '25.500', unit_price: '12345.00', is_optional: false,
        notes: JSON.stringify([{ text: 'בטון 1,480 ₪/מ״ק', bold: false }, { text: 'בתיאום עם התאגיד', bold: true }]) },
    ],
  }

  it('copies scope, quantities and notes but no price field', () => {
    const { scope } = buildWorkScope(quote)
    expect(scope.items.map((i) => [i.item_number, i.quantity, i.is_optional])).toEqual([[1, 25.5, false], [2, 2, true]])
    expect(JSON.parse(scope.items[0].notes)).toEqual([{ text: 'בתיאום עם התאגיד', bold: true }])
    expect(scope.project_description).toBe('העתקת שוחה.')
    const json = JSON.stringify(scope)
    for (const secret of ['12345', '54321', '98765', '1,480', 'שוטף', 'מכרז', 'הצעה', 'price']) expect(json).not.toContain(secret)
  })

  it('reports what was changed, for review on screen', () => {
    expect(buildWorkScope(quote).changes.map((c) => c.where)).toEqual(['סעיף 1 — הערה', 'תיאור הפרויקט', 'הערות והחרגות'])
  })
})
