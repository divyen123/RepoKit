export const mongoExample = [
  {
    name: 'customers',
    documents: [
      { _id: 'C101', name: 'Maya Chen', plan: 'Pro', active: true, orders: 14, profile: { city: 'Seattle', language: 'en' }, tags: ['design', 'beta'] },
      { _id: 'C102', name: 'Arun Das', plan: 'Free', active: true, orders: '3', profile: { city: 'Kochi', language: 'ml' }, tags: ['new'] },
      { _id: 'C103', name: 'Olivia Martin', plan: 'Pro', active: false, orders: 28, profile: { fullName: 'Liv Martin', city: 'Montreal', language: 'fr' }, tags: [] },
      { _id: 'C104', name: 'Ben Okoro', plan: 'Team', active: true, orders: 6, profile: { city: 'Lagos' }, tags: ['beta'] },
      { _id: 'C105', plan: 'Free', active: false, orders: 'unknown', profile: { fullName: 'Jo Clark', city: 'Perth', language: 'en' }, tags: [] },
      { _id: 'C106', name: 'Elena Ruiz', plan: 'Team', active: true, orders: '8', profile: { city: 'Madrid', language: 'es' }, tags: ['design'] },
    ],
  },
  {
    name: 'orders',
    documents: [
      { _id: 'O208', status: 'Paid', customerId: 'C101', total: 54, items: [{ productId: 'P02', qty: 2 }, { productId: 'P03', qty: 1 }] },
      { _id: 'O209', status: 'Pending', customerId: 'C103', total: 32, items: [{ productId: 'P01', qty: 1 }] },
      { _id: 'O210', status: 'Paid', customerId: 'C104', total: 36, items: [{ productId: 'P02', qty: 2 }] },
      { _id: 'O211', status: 'Refunded', customerId: 'C109', total: 18, items: [{ productId: 'P03', qty: 1 }] },
    ],
  },
  {
    name: 'products',
    documents: [
      { _id: 'P01', name: 'Canvas bag', price: 32, stock: 19 },
      { _id: 'P02', name: 'Stoneware mug', price: 18, stock: 45 },
      { _id: 'P03', name: 'Notebook', price: 18, stock: 0 },
    ],
  },
];
