@full-chest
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
