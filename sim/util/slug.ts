/** The longest a slug is kept. */
const SLUG_LONGEST : i32 = 80;

/** Whether this UTF-16 code is a lower-case letter a to z or a digit: what a slug keeps. */
function isSlugCode(code : number) : boolean {
    return (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
}

/**
 * A name as analytics keeps it: lower case, every run of anything but a to z and 0 to 9 as one `_`,
 * none at either end, cut to 80 long, and "unknown" for nothing. The site's own
 * (`slugify` in `src/shared/analytics.ts`) written without regular expressions, so the simulation
 * needs nothing from outside: `app/slugParity.test.ts` holds the two to the same answers.
 */
export function slugify(value : string) : string {
    const lower : string = value.toLowerCase();
    let slug : string = '';
    let isInGap : boolean = false;
    for (let i = 0; i < lower.length; i++) {
        if (!isSlugCode(lower.charCodeAt(i))) {
            isInGap = true;
            continue;
        }
        if (isInGap && slug.length > 0) slug += '_';
        slug += lower.charAt(i);
        isInGap = false;
    }
    slug = slug.slice(0, SLUG_LONGEST);
    return slug.length > 0 ? slug : 'unknown';
}
