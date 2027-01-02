# @no-error: a full chest is itself the shop's failure to trade, which every scenario here shows; the feature reads only the shop data's stock (its loading fails in data-refresh.feature), and the one nonsense stock, an admin shop's placeholder, is admin-shops.feature's @error scenario
# @no-touch: no control of its own; it marks rows (struck through, "Chest full") the same on every screen and leaves them out of the Deals and Best per item filters
# @no-keyboard: no control of its own; it marks rows and leaves them out of the Deals and Best per item filters
@full-chest @no-error @no-touch @no-keyboard
Feature: Shops with a full chest
  As a buyer
  I want to see when a shop's chest is too full to take my payment
  So that I don't walk to a bargain that refuses to trade, and it doesn't skew the prices

  Background:
    Given a shop with a full chest sells golden carrots far below the other emerald shops
    When I search for "Golden carrot" in the want field

  Scenario: The offer stays visible and says its chest is full
    Then the offer "64 Golden carrot for 1 Emerald" shows a full chest
    And the row of "64 Golden carrot for 1 Emerald" is struck through, but not its + button
    And the row of "16 Golden carrot for 1 Emerald block" is not struck through
    And the deal tooltip of "64 Golden carrot for 1 Emerald" reads "Chest full"

  Scenario: A full chest is no deal
    Then the offer "64 Golden carrot for 1 Emerald" is listed
    When I turn on the "Deals" filter in the Buying menu
    Then the offer "64 Golden carrot for 1 Emerald" is not listed

  Scenario: A full chest is not the best offer for its item
    Then the offer "64 Golden carrot for 1 Emerald" is listed
    When I turn on the "Best per item" filter in the Buying menu
    Then the offer "64 Golden carrot for 1 Emerald" is not listed
    And the offer "16 Golden carrot for 1 Emerald block" is listed

  Scenario: A nearly full chest takes only a few more payments
    Given a shop with a nearly full chest sells diamonds for 11 Emerald blocks, and could hand out 3392
    When I search for "Diamond" in the want field
    Then the offer "1 Diamond for 11 Emerald block" shows room for only 5 trades
    And the row of "1 Diamond for 11 Emerald block" is not struck through
