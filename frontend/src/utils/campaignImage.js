/** Medical terms take priority over broad category words such as child. */
export function getCampaignImage(title = '', description = '') {
  const text = `${title} ${description}`.toLowerCase();
  if (/medic|health|hospital|surgery|surgical|clinic|patient|icu/.test(text)) return '/images/campaign_healthcare.jpg';
  if (/water|borehole|well|filtrat|flood/.test(text)) return '/images/campaign_clean_water.jpg';
  if (/solar|electric|energy|lamp/.test(text)) return '/images/campaign_solar.jpg';
  if (/food|meal|nutrition|nutritious|hunger|kitchen/.test(text)) return '/images/campaign_food.jpg';
  if (/educ|school|classroom|child|learn|stem|reading|book/.test(text)) return '/images/campaign_education.jpg';
  return '/images/hero_heart_hands.jpg';
}
