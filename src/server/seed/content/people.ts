import "server-only";
import type { LanguageProficiency } from "@/lib/domain/enums";

/**
 * Names, places and languages for demo people. Names are combined at random
 * from common first and last names; combinations that belong to well-known
 * public figures are refused (`isBlockedName`), and the surnames of famous
 * families and celebrities are left out of the pools altogether.
 */

export type RegionKey = "india" | "anglo" | "europe" | "latam" | "africa" | "asia" | "mena";

export interface RegionPool {
  key: RegionKey;
  female: readonly string[];
  male: readonly string[];
  last: readonly string[];
  places: readonly (readonly [city: string, country: string])[];
  /** Languages other than English that people from the region commonly list. */
  languages: readonly string[];
}

const INDIA: RegionPool = {
  key: "india",
  female: [
    "Aanya", "Aditi", "Ananya", "Anjali", "Aparna", "Bhavna", "Charvi", "Deepa", "Devika", "Diya",
    "Gauri", "Gayatri", "Harini", "Ishita", "Isha", "Jahnavi", "Kavya", "Kirti", "Lavanya", "Madhuri",
    "Mansi", "Meenal", "Megha", "Mitali", "Nandini", "Neha", "Nikita", "Nisha", "Pallavi", "Pooja",
    "Radhika", "Rashmi", "Ritika", "Riya", "Sakshi", "Sanjana", "Shreya", "Shruti", "Sneha", "Swati",
    "Tanvi", "Trisha", "Vaishnavi", "Vidya", "Zoya", "Farah", "Simran", "Harpreet", "Ayesha", "Rukmini",
  ],
  male: [
    "Aarav", "Abhinav", "Aditya", "Akash", "Amol", "Anirudh", "Arjun", "Ashwin", "Chirag", "Darshan",
    "Dev", "Dhruv", "Gaurav", "Harsh", "Ishaan", "Jatin", "Karan", "Kunal", "Lokesh", "Manish",
    "Mihir", "Naveen", "Nikhil", "Omkar", "Pranav", "Pratik", "Rajat", "Rohan", "Sahil", "Sameer",
    "Sandeep", "Saurabh", "Shreyas", "Siddharth", "Sumit", "Tanmay", "Tarun", "Varun", "Vikram", "Vivek",
    "Yash", "Zubin", "Imran", "Faisal", "Gurpreet", "Joel", "Kabir", "Rehan", "Arvind", "Sanjay",
  ],
  last: [
    "Iyer", "Nair", "Menon", "Pillai", "Reddy", "Rao", "Naidu", "Shetty", "Hegde", "Kamath",
    "Kulkarni", "Deshpande", "Joshi", "Patil", "Gokhale", "Bhosale", "Sawant", "Shinde", "Patel", "Shah",
    "Mehta", "Desai", "Trivedi", "Parekh", "Sharma", "Verma", "Gupta", "Agarwal", "Jain", "Saxena",
    "Srivastava", "Mishra", "Tiwari", "Pandey", "Chauhan", "Rathore", "Malhotra", "Kapadia", "Arora", "Bhatia",
    "Sethi", "Banerjee", "Chatterjee", "Mukherjee", "Ghosh", "Bose", "Sen", "Das", "Dutta",
    "Kaur", "Gill", "Sandhu", "Dhillon", "Fernandes", "D'Souza", "Pereira", "Siddiqui", "Qureshi", "Ansari",
    "Krishnan", "Subramanian", "Venkatesh", "Raghavan", "Bhat", "Acharya", "Mohanty", "Panda", "Baruah", "Lal",
  ],
  places: [
    ["Bengaluru", "India"], ["Mumbai", "India"], ["Pune", "India"], ["Hyderabad", "India"], ["Chennai", "India"],
    ["New Delhi", "India"], ["Gurugram", "India"], ["Noida", "India"], ["Kolkata", "India"], ["Ahmedabad", "India"],
    ["Jaipur", "India"], ["Kochi", "India"], ["Indore", "India"], ["Chandigarh", "India"], ["Coimbatore", "India"],
    ["Lucknow", "India"], ["Bhubaneswar", "India"], ["Thiruvananthapuram", "India"], ["Nagpur", "India"], ["Vadodara", "India"],
    ["Mysuru", "India"], ["Visakhapatnam", "India"], ["Surat", "India"], ["Panaji", "India"], ["Dehradun", "India"],
    ["Guwahati", "India"], ["Mangaluru", "India"], ["Nashik", "India"], ["Bhopal", "India"], ["Madurai", "India"],
  ],
  languages: ["Hindi", "Marathi", "Tamil", "Telugu", "Kannada", "Malayalam", "Bengali", "Gujarati", "Punjabi", "Urdu", "Odia", "Konkani"],
};

const ANGLO: RegionPool = {
  key: "anglo",
  female: ["Olivia", "Amelia", "Charlotte", "Grace", "Hannah", "Isla", "Lucy", "Megan", "Chloe", "Ellie", "Abigail", "Rachel", "Laura", "Natalie", "Erin", "Holly", "Bethany", "Freya"],
  male: ["Oliver", "Harry", "Jack", "Noah", "Ethan", "Samuel", "Liam", "Owen", "Callum", "Rhys", "Nathan", "Connor", "Toby", "Aaron", "Felix", "Isaac", "Joel", "Rory"],
  last: ["Bennett", "Harper", "Fletcher", "Whitaker", "Lawson", "Pritchard", "Holloway", "Ashworth", "Kendall", "Marsh", "Doyle", "Gallagher", "Brennan", "McAllister", "Sutherland", "Thornton", "Walsh", "Hargreaves", "Calloway", "Pembroke", "Rowe", "Tanner"],
  places: [
    ["London", "United Kingdom"], ["Manchester", "United Kingdom"], ["Bristol", "United Kingdom"], ["Edinburgh", "United Kingdom"], ["Leeds", "United Kingdom"],
    ["Dublin", "Ireland"], ["Cork", "Ireland"], ["Toronto", "Canada"], ["Vancouver", "Canada"], ["Austin", "United States"],
    ["Chicago", "United States"], ["Seattle", "United States"], ["Denver", "United States"], ["Sydney", "Australia"], ["Melbourne", "Australia"],
    ["Brisbane", "Australia"], ["Auckland", "New Zealand"], ["Wellington", "New Zealand"],
  ],
  languages: ["French", "Spanish", "German"],
};

const EUROPE: RegionPool = {
  key: "europe",
  female: ["Sofia", "Lena", "Marta", "Elena", "Ingrid", "Anouk", "Klara", "Giulia", "Camille", "Inès", "Zuzana", "Ewa", "Ana", "Mia", "Johanna", "Nora"],
  male: ["Lukas", "Mateo", "Jonas", "Matteo", "Tomasz", "Pieter", "Henrik", "Luca", "Hugo", "Mikkel", "Andrei", "Bruno", "Nils", "Pavel", "Diego", "Elias"],
  last: ["Novak", "Kowalczyk", "Jansen", "Rossi", "Moreau", "Fischer", "Lindqvist", "Santos", "Horvat", "Dvořák", "Bergström", "De Vries", "Ferreira", "Lambert", "Popescu", "Wójcik", "Hansen", "Esposito", "Keller", "Vogel"],
  places: [
    ["Berlin", "Germany"], ["Munich", "Germany"], ["Lisbon", "Portugal"], ["Porto", "Portugal"], ["Amsterdam", "Netherlands"],
    ["Rotterdam", "Netherlands"], ["Warsaw", "Poland"], ["Kraków", "Poland"], ["Barcelona", "Spain"], ["Valencia", "Spain"],
    ["Paris", "France"], ["Lyon", "France"], ["Stockholm", "Sweden"], ["Copenhagen", "Denmark"], ["Tallinn", "Estonia"],
    ["Prague", "Czechia"], ["Bucharest", "Romania"], ["Milan", "Italy"], ["Zagreb", "Croatia"], ["Vienna", "Austria"],
  ],
  languages: ["German", "Portuguese", "Dutch", "Polish", "Spanish", "French", "Swedish", "Italian", "Romanian", "Czech"],
};

const LATAM: RegionPool = {
  key: "latam",
  female: ["Valentina", "Camila", "Isabela", "Mariana", "Lucía", "Daniela", "Gabriela", "Fernanda", "Renata", "Paula", "Carolina", "Juliana"],
  male: ["Santiago", "Mateus", "Sebastián", "Nicolás", "Tomás", "Rafael", "Joaquín", "Felipe", "Andrés", "Gustavo", "Leonardo", "Emiliano"],
  last: ["Ramírez", "Castillo", "Moreno", "Herrera", "Oliveira", "Carvalho", "Mendoza", "Vargas", "Rojas", "Guerrero", "Ortega", "Paredes", "Cardoso", "Barbosa", "Fuentes", "Salazar"],
  places: [
    ["São Paulo", "Brazil"], ["Florianópolis", "Brazil"], ["Mexico City", "Mexico"], ["Guadalajara", "Mexico"], ["Buenos Aires", "Argentina"],
    ["Córdoba", "Argentina"], ["Bogotá", "Colombia"], ["Medellín", "Colombia"], ["Lima", "Peru"], ["Santiago", "Chile"], ["Montevideo", "Uruguay"],
  ],
  languages: ["Spanish", "Portuguese"],
};

const AFRICA: RegionPool = {
  key: "africa",
  female: ["Amara", "Wanjiru", "Thandiwe", "Adaeze", "Nia", "Zanele", "Akosua", "Imani", "Chiamaka", "Lerato", "Esi", "Nomsa"],
  male: ["Chidi", "Kwame", "Tendai", "Babajide", "Otieno", "Sipho", "Kofi", "Emeka", "Jabari", "Thabo", "Yaw", "Musa"],
  last: ["Okafor", "Mensah", "Mwangi", "Ndlovu", "Adeyemi", "Boateng", "Nwosu", "Owusu", "Dlamini", "Kariuki", "Eze", "Asante", "Mokoena", "Njoroge"],
  places: [
    ["Lagos", "Nigeria"], ["Abuja", "Nigeria"], ["Nairobi", "Kenya"], ["Mombasa", "Kenya"], ["Accra", "Ghana"],
    ["Kumasi", "Ghana"], ["Cape Town", "South Africa"], ["Johannesburg", "South Africa"], ["Kigali", "Rwanda"], ["Kampala", "Uganda"],
  ],
  languages: ["Swahili", "Yoruba", "Igbo", "Zulu", "Twi", "French"],
};

const ASIA: RegionPool = {
  key: "asia",
  female: ["Mei Lin", "Siti", "Linh", "Yuna", "Ji-woo", "Aiko", "Nurul", "Hana", "Thi Mai", "Xin Yi", "Aisha", "Mika"],
  male: ["Wei Jie", "Arif", "Minh", "Haruto", "Joon-ho", "Daniel", "Hafiz", "Kenji", "Bao", "Jun Hao", "Rizal", "Tuan"],
  last: ["Tan", "Lim", "Nguyen", "Reyes", "Rahman", "Wong", "Chen", "Ong", "Santoso", "Tanaka", "Park", "Kim", "Pham", "Ismail", "Goh", "Aquino"],
  places: [
    ["Singapore", "Singapore"], ["Kuala Lumpur", "Malaysia"], ["Penang", "Malaysia"], ["Manila", "Philippines"], ["Cebu", "Philippines"],
    ["Jakarta", "Indonesia"], ["Bandung", "Indonesia"], ["Ho Chi Minh City", "Vietnam"], ["Hanoi", "Vietnam"], ["Bangkok", "Thailand"],
    ["Seoul", "South Korea"], ["Tokyo", "Japan"], ["Osaka", "Japan"], ["Taipei", "Taiwan"],
  ],
  languages: ["Malay", "Mandarin", "Vietnamese", "Filipino", "Indonesian", "Japanese", "Korean", "Thai"],
};

const MENA: RegionPool = {
  key: "mena",
  female: ["Layla", "Fatima", "Zara", "Noor", "Mariam", "Yasmin", "Rania", "Dilani", "Anusha", "Sabina", "Hiba", "Tasnim"],
  male: ["Omar", "Yusuf", "Ahmed", "Karim", "Tariq", "Hamza", "Nuwan", "Kasun", "Bikash", "Rafiq", "Samir", "Bilal"],
  last: ["Haddad", "Nasser", "Farooq", "Hassan", "Khalil", "Mansour", "Perera", "Fernando", "Jayasinghe", "Shrestha", "Gurung", "Hossain", "Chowdhury", "Aziz", "Saleh", "Rahimi"],
  places: [
    ["Dubai", "United Arab Emirates"], ["Abu Dhabi", "United Arab Emirates"], ["Doha", "Qatar"], ["Muscat", "Oman"], ["Amman", "Jordan"],
    ["Riyadh", "Saudi Arabia"], ["Colombo", "Sri Lanka"], ["Kandy", "Sri Lanka"], ["Kathmandu", "Nepal"], ["Dhaka", "Bangladesh"], ["Cairo", "Egypt"],
  ],
  languages: ["Arabic", "Sinhala", "Tamil", "Nepali", "Bengali", "Urdu"],
};

export const REGIONS: Record<RegionKey, RegionPool> = {
  india: INDIA,
  anglo: ANGLO,
  europe: EUROPE,
  latam: LATAM,
  africa: AFRICA,
  asia: ASIA,
  mena: MENA,
};

/** Where demo freelancers come from (weights). */
export const FREELANCER_REGION_WEIGHTS: readonly (readonly [RegionKey, number])[] = [
  ["india", 58],
  ["anglo", 10],
  ["europe", 9],
  ["latam", 6],
  ["africa", 7],
  ["asia", 6],
  ["mena", 4],
];

/** Where demo clients are based (weights). */
export const CLIENT_REGION_WEIGHTS: readonly (readonly [RegionKey, number])[] = [
  ["india", 60],
  ["anglo", 15],
  ["europe", 8],
  ["mena", 8],
  ["asia", 5],
  ["africa", 3],
  ["latam", 1],
];

/** Cities where people of Indian origin in the demo live outside India. */
export const INDIAN_DIASPORA_PLACES: readonly (readonly [string, string])[] = [
  ["Dubai", "United Arab Emirates"],
  ["Singapore", "Singapore"],
  ["London", "United Kingdom"],
  ["Toronto", "Canada"],
  ["San Jose", "United States"],
  ["Melbourne", "Australia"],
  ["Berlin", "Germany"],
];

/**
 * Full names of well-known people that a random combination could produce.
 * Compared case-insensitively; a match is re-rolled.
 */
const BLOCKED_FULL_NAMES = new Set(
  [
    "Rohit Sharma", "Amit Shah", "Kiran Rao", "Arjun Rampal", "Kunal Shah", "Aman Gupta", "Vineeta Singh", "Anupam Mittal",
    "Nikhil Kamath", "Kapil Sharma", "Sameer Patil", "Shreyas Iyer", "Venkatesh Iyer", "Varun Dhawan", "Sanjay Dutt",
    "Rahul Gupta", "Ishaan Kishan", "Akash Chopra", "Pooja Bhatt", "Karan Patel", "Sakshi Malik", "Varun Chakravarthy",
    "Dhruv Jurel", "Arjun Kapoor", "Harsh Goenka", "Sandeep Patil", "Kavya Maran", "Vikram Seth", "Naveen Patnaik",
    "Nandini Das", "Shruti Haasan", "Radhika Apte", "Ritika Sajdeh", "Pallavi Joshi", "Tanmay Bhat", "Gaurav Gera",
    "Aditi Rao", "Dev Patel", "Ananya Pandey", "Siddharth Malhotra", "Sneha Ullal", "Kunal Kapoor", "Kabir Bedi",
    "Harry Kane", "Jack Grealish", "Harry Styles", "Noah Lyles", "Liam Payne", "Joe Root", "Owen Farrell",
    "Lucy Bronze", "Grace Harper", "Mateo Kovacic", "Luca Rossi", "Hugo Lloris", "Diego Moreno", "Kim Park",
    "Daniel Kim", "Daniel Tan", "Kofi Annan", "Yaw Boateng", "Omar Hassan", "Karim Benzema", "Ahmed Hassan",
    "Nuwan Pradeep", "Kasun Rajitha", "Zara Khan", "Imran Khan", "Imran Qureshi", "Sania Shah", "Farah Khan",
    "Manish Malhotra", "Riya Sen", "Pooja Hegde", "Sneha Reddy", "Kavya Reddy", "Neha Sharma", "Ritika Singh",
  ].map((name) => name.toLowerCase()),
);

export function isBlockedName(fullName: string): boolean {
  return BLOCKED_FULL_NAMES.has(fullName.toLowerCase());
}

/** Spoken languages for a profile: English plus what is common where the person is from. */
export interface LanguageChoice {
  name: string;
  proficiency: LanguageProficiency;
}

/** Universities and colleges by region for education entries (large public institutions). */
export const SCHOOLS: Record<RegionKey, readonly string[]> = {
  india: [
    "University of Mumbai", "University of Delhi", "Anna University", "Savitribai Phule Pune University", "Osmania University",
    "Jadavpur University", "University of Calcutta", "Gujarat University", "University of Rajasthan", "Visvesvaraya Technological University",
    "Cochin University of Science and Technology", "Andhra University", "University of Hyderabad", "Panjab University", "Bangalore University",
  ],
  anglo: ["University of Manchester", "University of Leeds", "University College Dublin", "University of Toronto", "University of Melbourne", "University of Auckland", "University of Bristol", "Monash University"],
  europe: ["Technical University of Munich", "University of Lisbon", "University of Amsterdam", "University of Warsaw", "University of Barcelona", "KTH Royal Institute of Technology", "Charles University", "University of Copenhagen"],
  latam: ["University of São Paulo", "National Autonomous University of Mexico", "University of Buenos Aires", "National University of Colombia", "Pontifical Catholic University of Chile"],
  africa: ["University of Lagos", "University of Nairobi", "University of Ghana", "University of Cape Town", "University of Rwanda"],
  asia: ["National University of Singapore", "University of Malaya", "University of the Philippines", "Universitas Indonesia", "Vietnam National University", "Seoul National University"],
  mena: ["American University of Sharjah", "University of Colombo", "Tribhuvan University", "University of Dhaka", "University of Jordan", "Cairo University"],
};
