int main() {
    int n, q;
    cin >> n >> q;
    vector<int> a(n);
    for (int i = 0; i < n; i++) cin >> a[i];
    sort(a.begin(), a.end());
    while (q--) {
        int x; cin >> x;
        cout << binarySearch(a, x) << "\n";
    }
    return 0;
}