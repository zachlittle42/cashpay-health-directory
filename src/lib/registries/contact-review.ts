import type { RegistryRow } from './index';

// Keep the dated government records intact. Apply first-party information
// only to the exact branch and contact reviewed. Recheck any changed snapshot.
export function reviewContact(row: RegistryRow): RegistryRow {
  if (row.regionSlug === 'istanbul' && row.category === 'polyclinic') {
    // Suppression must survive a change of registry row number.
    const name = row.name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ı/g,'i').trim();
    if (name.replace(/\s+/g, ' ') === 'ozel alana poliklinigi') {
      return { ...row, address: '', phone: '', email: undefined, website: undefined, historical: true };
    }
  }
  if (row.historical || row.website) return row;

  // Checked 2027-01-01 UTC. The Korean site confirms the local number.
  // The clinic's street address and Seoul facility A1103327 agree on floor 6.
  if (row.regionSlug === 'seoul' && row.district === 'Gangnam-gu' && row.category === 'clinic') {
    if (row.id === 'M-2016-01-08-4381' && row.name === 'UMNAGUMO Plastic Surgery' &&
        row.address === '92 Nonhyeon-dong, Gangnam-gu, Seoul, Republic of Korea' && row.phone === '+82-02-512-6838') {
      return {
        ...row, website: 'https://www.bust1.com/en', phone: '+82 2 512 6838',
        clinicContact: { street: '6F, SB Tower, 318 Dosan-daero, Gangnam-gu, Seoul' },
      };
    }
    // The clinic also publishes this exact registration number.
    if (row.id === 'M-2020-01-08-5773' && row.name === 'U&U Plastic Surgery' &&
        row.address === '819 Nonhyeon-ro, Gangnam-gu, Seoul, Republic of Korea' && row.phone === '+82-02-544-6996') {
      return { ...row, website: 'https://unupskorea.com/', phone: '+82 2 544 6996' };
    }
  }

  // The clinic lists a different number for the same block and unit.
  if (row.regionSlug === 'istanbul' && row.district === 'Zeytinburnu' && row.category === 'dental' &&
      row.id === 'other-983' && row.name === 'Özel Klinik Aura Ağız ve Diş Sağlığı Polikliniği' &&
      row.address === 'Maltepe Mah. Begonya Sok. Beyaz Rezidans B Blok No:3 F Zeytinburnu/İstanbul' &&
      row.phone === '0 538 314 87 30') {
    return {
      ...row, website: 'https://clinicaura.com/contact/', phone: '+90 539 659 1602',
      clinicContact: { name: 'Klinik AURA', phoneDiffers: true },
    };
  }
  return row;
}
