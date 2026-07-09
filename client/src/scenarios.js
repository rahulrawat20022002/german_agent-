// Everyday scenarios the learner can pick to start a conversation.
// `prompt` is the scenario label passed to the backend system prompt.
export const SCENARIOS = [
  { id: "free", emoji: "💬", title: "Free chat", prompt: null,
    blurb: "No set topic — just talk." },
  { id: "food", emoji: "🍽️", title: "Ordering food", prompt: "Ordering food at a restaurant or café",
    blurb: "Order a meal, ask about dishes." },
  { id: "coworker", emoji: "☕", title: "Coworker small talk", prompt: "Small talk with a coworker during a break",
    blurb: "Weekend, weather, casual chat." },
  { id: "shopping", emoji: "🛒", title: "Shopping", prompt: "Shopping in a store (clothes, groceries, electronics)",
    blurb: "Ask for sizes, prices, help." },
  { id: "directions", emoji: "🗺️", title: "Asking directions", prompt: "Asking a stranger for directions on the street",
    blurb: "Find your way in the city." },
  { id: "doctor", emoji: "🩺", title: "Doctor's appointment", prompt: "At the doctor's office describing symptoms",
    blurb: "Describe how you feel." },
  { id: "weekend", emoji: "🎉", title: "Weekend plans", prompt: "Talking about weekend plans with a friend",
    blurb: "Make plans, suggest activities." },
  { id: "apartment", emoji: "🏠", title: "Roommate / apartment", prompt: "Talking with a roommate about the apartment and chores",
    blurb: "Chores, rent, shared living." },
  { id: "buergeramt", emoji: "🏛️", title: "At the Bürgeramt", prompt: "At the Bürgeramt registering an address or handling paperwork (Anmeldung)",
    blurb: "German bureaucracy practice." },
];
