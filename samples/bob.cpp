#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;
int findIt(vector<int>& nums, int key)
{
  int lo = 0, hi = nums.size() - 1;
  while (lo <= hi)
  {
    int m = lo + (hi - lo) / 2;
    if (nums[m] == key) return m;
    else if (nums[m] < key) lo = m + 1;
    else hi = m - 1;
  }
  return -1;
}
int main()
{
  int count, queries;
  cin >> count >> queries;
  vector<int> data(count);
  for (int j = 0; j < count; j++) cin >> data[j];
  sort(data.begin(), data.end());
  while (queries--)
  {
    int v; cin >> v;
    cout << findIt(data, v) << "\n";
  }
  return 0;
}